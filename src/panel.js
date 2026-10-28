"use strict";

const CSS = require("./panel.css");

function renderMessage(message) {
  return renderDocument(`<p class="empty">${escapeHtml(message)}</p>`);
}

function renderImageInfo(info, location, options = {}) {
  const rows = [
    ["Dimensions", formatDimensions(info) ?? "Not available"],
    ["Megapixels", formatMegapixels(info)],
    ["Aspect ratio", formatAspectRatio(info)],
    ["Orientation", info.orientation],
    ["Created", formatTimestamp(info.created)],
    ["Read", formatTimestamp(info.lastRead) ?? "Not available"],
    ["Wrote", formatTimestamp(info.lastWrote) ?? "Not available"],
    ["File size", formatBytes(info.fileSize)],
    ["Uncompressed size", formatUncompressed(info)],
    [
      "Gzipped size",
      info.gzippedSize === null || info.gzippedSize === undefined
        ? null
        : formatBytes(info.gzippedSize),
    ],
    ["Bit depth", formatBitDepth(info)],
    ["Encoding", info.encoding],
    ["Chroma subsampling", info.chroma],
    ["Color profile", info.colorProfile],
    ["Color primaries", info.colorPrimaries],
    ["Transfer", info.transfer],
    ["MaxCLL", formatNits(info.maxCll)],
    ["MaxFALL", formatNits(info.maxFall)],
    ["Animation", formatAnimation(info.animation)],
    [
      "Images",
      info.imageCount > 1 ? `${info.imageCount} (showing the largest)` : null,
    ],
  ];
  const exifLabels = Object.keys(info.exif).sort((left, right) =>
    left.localeCompare(right, "en"),
  );
  const exif = exifLabels.length
    ? `<section class="exif"><h2>EXIF</h2><table>${exifLabels
        .map((label) => row(label, info.exif[label]))
        .join("")}</table></section>`
    : "";
  const detailsHeading = exif ? "<h2>Details</h2>" : "";
  const meta = [
    formatLabel(info.format),
    location && location !== info.fileName ? location : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const note = info.note ? `<p class="note">${escapeHtml(info.note)}</p>` : "";
  const preview = previewImage(info, options.previewSrc);

  return renderDocument(`
    <h1>${escapeHtml(info.fileName)}</h1>
    ${meta ? `<p class="meta">${escapeHtml(meta)}</p>` : ""}
    <div class="summary">
      <section>
        ${detailsHeading}
        <table>${rows.map(([label, value]) => row(label, value)).join("")}</table>
      </section>
      ${exif}
      ${preview}
    </div>
    ${note}
  `);
}

function previewImage(info, previewSrc) {
  if (info.format !== "svg" || !previewSrc) {
    return "";
  }
  return `<img class="preview" alt="${escapeHtml(info.fileName)}" src="${escapeHtml(previewSrc)}">`;
}

function renderDocument(body) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Image Info</title>
<style>${CSS}</style>
</head>
<body>
${body}
</body>
</html>`;
}

function row(label, value) {
  if (value === null || value === undefined || value === "") {
    return "";
  }
  return `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(value)}</td></tr>`;
}

function formatDimensions(info) {
  if (!info.dimensions) {
    return null;
  }
  const text = `${formatNumber(info.dimensions.width)} × ${formatNumber(info.dimensions.height)}`;
  return info.dimensionNote ? `${text} (${info.dimensionNote})` : text;
}

function formatMegapixels(info) {
  if (!info.dimensions) {
    return null;
  }
  const pixels = info.dimensions.width * info.dimensions.height;
  if (!Number.isFinite(pixels) || pixels <= 0) {
    return null;
  }
  const megapixels = pixels / 1_000_000;
  if (megapixels < 0.01) {
    return null;
  }
  const digits = megapixels >= 10 ? 1 : 2;
  let shown = megapixels.toFixed(digits);
  if (shown.includes(".")) {
    shown = shown.replace(/0+$/u, "").replace(/\.$/u, "");
  }
  return `${shown} MP`;
}

function formatAspectRatio(info) {
  if (!info.dimensions) {
    return null;
  }
  const { height, width } = info.dimensions;
  if (!(width > 0) || !(height > 0)) {
    return null;
  }
  const ratio = width / height;
  const known = [
    [1, 1],
    [5, 4],
    [4, 3],
    [3, 2],
    [16, 10],
    [16, 9],
    [21, 9],
    [2, 1],
    [3, 1],
    [1, 2],
    [1, 3],
    [9, 16],
    [2, 3],
    [3, 4],
    [4, 5],
  ];
  for (const [knownWidth, knownHeight] of known) {
    const knownRatio = knownWidth / knownHeight;
    if (Math.abs(ratio - knownRatio) / knownRatio < 0.01) {
      return `${knownWidth}:${knownHeight}`;
    }
  }
  const roundedWidth = Math.round(width);
  const roundedHeight = Math.round(height);
  const divisor = greatestCommonDivisor(roundedWidth, roundedHeight);
  const reducedWidth = roundedWidth / divisor;
  const reducedHeight = roundedHeight / divisor;
  if (reducedWidth <= 30 && reducedHeight <= 30) {
    return `${reducedWidth}:${reducedHeight}`;
  }
  const shown = (ratio >= 1 ? ratio : 1 / ratio)
    .toFixed(2)
    .replace(/\.?0+$/u, "");
  return ratio >= 1 ? `${shown}:1` : `1:${shown}`;
}

function greatestCommonDivisor(left, right) {
  let current = Math.abs(left);
  let remainder = Math.abs(right);
  while (remainder) {
    const next = current % remainder;
    current = remainder;
    remainder = next;
  }
  return current || 1;
}

function formatUncompressed(info) {
  // BMP pixel data is almost always stored raw, so this repeats the file size.
  if (
    info.format === "bmp" ||
    !info.dimensions ||
    typeof info.bitsPerPixel !== "number"
  ) {
    return null;
  }
  const bits =
    info.dimensions.width * info.dimensions.height * info.bitsPerPixel;
  if (!Number.isFinite(bits) || bits <= 0) {
    return null;
  }
  return formatBytes(Math.ceil(bits / 8));
}

function formatNits(value) {
  if (typeof value !== "number" || value <= 0) {
    return null;
  }
  return `${Math.round(value).toLocaleString("en-US")} nits`;
}

function formatAnimation(animation) {
  if (
    !animation ||
    typeof animation.frames !== "number" ||
    animation.frames < 2
  ) {
    return null;
  }
  const parts = [`${formatNumber(animation.frames)} frames`];
  if (typeof animation.durationMs === "number" && animation.durationMs > 0) {
    parts.push(formatDuration(animation.durationMs));
  }
  if (animation.loops === 0) {
    parts.push("forever");
  } else if (typeof animation.loops === "number" && animation.loops > 0) {
    parts.push(
      animation.loops === 1 ? "once" : `${formatNumber(animation.loops)} times`,
    );
  }
  return parts.join(", ");
}

function formatDuration(milliseconds) {
  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)} ms`;
  }
  const seconds = milliseconds / 1000;
  if (seconds < 60) {
    const shown = (
      seconds >= 10 ? seconds.toFixed(0) : seconds.toFixed(1)
    ).replace(/\.0$/u, "");
    return `${shown} s`;
  }
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes} min ${rest} s`;
}

function formatBitDepth(info) {
  if (info.bitDepth === null) {
    return info.bitsPerPixel === null
      ? null
      : `${formatNumber(info.bitsPerPixel)} bits per pixel`;
  }
  const depth = `${formatNumber(info.bitDepth)}-bit`;
  if (info.colorType === "Indexed") {
    return `${depth} indexed`;
  }
  let text = info.colorType ? `${depth} ${info.colorType}` : depth;
  if (info.bitsPerPixel !== null && info.bitsPerPixel !== info.bitDepth) {
    text += ` (${formatNumber(info.bitsPerPixel)} bits per pixel)`;
  }
  return text;
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return `${bytes.toLocaleString("en-US")} bytes`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const rounded = value >= 10 ? value.toFixed(0) : value.toFixed(1);
  const shown = rounded.endsWith(".0") ? rounded.slice(0, -2) : rounded;
  return `${shown} ${units[unitIndex]} (${bytes.toLocaleString("en-US")} bytes)`;
}

function formatTimestamp(date) {
  if (
    !(date instanceof Date) ||
    Number.isNaN(date.getTime()) ||
    date.getTime() <= 0
  ) {
    return null;
  }
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    second: "2-digit",
    year: "numeric",
  }).format(date);
}

function formatNumber(value) {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(Math.round(value * 100) / 100);
}

function formatLabel(format) {
  if (!format) {
    return null;
  }
  if (format === "jpeg") {
    return "JPEG";
  }
  if (format === "svg") {
    return "SVG";
  }
  return format.toUpperCase();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

module.exports = {
  formatBitDepth,
  formatBytes,
  renderImageInfo,
  renderMessage,
};
