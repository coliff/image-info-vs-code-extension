"use strict";

const CSS = require("./panel.css");
const { language, localize } = require("./l10n");

function renderMessage(message) {
  return renderDocument(`<p class="empty">${escapeHtml(message)}</p>`);
}

function renderImageInfo(info, location, options = {}) {
  const rows = [
    [
      localize("Dimensions"),
      formatDimensions(info) ?? localize("Not available"),
    ],
    [localize("Megapixels"), formatMegapixels(info)],
    [localize("Aspect ratio"), formatAspectRatio(info)],
    [localize("Orientation"), translate(info.orientation)],
    [localize("File size"), formatBytes(info.fileSize)],
    [
      localize("Uncompressed size"),
      options.showUncompressedSize ? formatUncompressed(info) : null,
    ],
    [
      localize("Gzipped size"),
      info.gzippedSize === null || info.gzippedSize === undefined
        ? null
        : formatBytes(info.gzippedSize),
    ],
    [localize("Bit depth"), formatBitDepth(info)],
    [localize("Encoding"), translate(info.encoding)],
    [localize("Chroma subsampling"), info.chroma],
    [localize("Color profile"), info.colorProfile],
    [localize("Color primaries"), info.colorPrimaries],
    [localize("Transfer"), translate(info.transfer)],
    ["MaxCLL", formatNits(info.maxCll)],
    ["MaxFALL", formatNits(info.maxFall)],
    [localize("Animation"), formatAnimation(info.animation)],
    [
      localize("Images"),
      info.imageCount > 1
        ? localize("{0} (showing the largest)", info.imageCount)
        : null,
    ],
    [localize("Created"), formatTimestamp(info.created)],
    [
      localize("Read"),
      formatTimestamp(info.lastRead) ?? localize("Not available"),
    ],
    [
      localize("Modified"),
      formatTimestamp(info.lastWrote) ?? localize("Not available"),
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
  const detailsHeading = exif
    ? `<h2>${escapeHtml(localize("Details"))}</h2>`
    : "";
  const meta = [
    formatLabel(info.format),
    location && location !== info.fileName ? location : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const note = info.note
    ? `<p class="note">${escapeHtml(localize(info.note))}</p>`
    : "";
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
<html lang="${escapeHtml(language())}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(localize("Image Info"))}</title>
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
  return info.dimensionNote
    ? `${text} (${localize(info.dimensionNote)})`
    : text;
}

function formatMegapixels(info) {
  if (info.format === "svg" || !info.dimensions) {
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
  const shown = megapixels.toLocaleString(displayLocale(), {
    maximumFractionDigits: megapixels >= 10 ? 1 : 2,
  });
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
  // SVG sizes can be fractions, which have no whole-number ratio.
  if (Number.isInteger(width) && Number.isInteger(height)) {
    const divisor = greatestCommonDivisor(width, height);
    const reducedWidth = width / divisor;
    const reducedHeight = height / divisor;
    if (reducedWidth <= 30 && reducedHeight <= 30) {
      return `${reducedWidth}:${reducedHeight}`;
    }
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
  if (!info.dimensions || typeof info.bitsPerPixel !== "number") {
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
  return `${Math.round(value).toLocaleString(displayLocale())} nits`;
}

function formatAnimation(animation) {
  if (
    !animation ||
    typeof animation.frames !== "number" ||
    animation.frames < 2
  ) {
    return null;
  }
  const parts = [localize("{0} frames", formatNumber(animation.frames))];
  if (typeof animation.durationMs === "number" && animation.durationMs > 0) {
    parts.push(formatDuration(animation.durationMs));
  }
  if (animation.loops === 0) {
    parts.push(localize("forever"));
  } else if (typeof animation.loops === "number" && animation.loops > 0) {
    parts.push(
      animation.loops === 1
        ? localize("once")
        : localize("{0} times", formatNumber(animation.loops)),
    );
  }
  return parts.join(", ");
}

function formatDuration(milliseconds) {
  if (Math.round(milliseconds) < 1000) {
    return `${Math.round(milliseconds)} ms`;
  }
  const seconds = milliseconds / 1000;
  const shownSeconds =
    seconds >= 10
      ? seconds.toFixed(0)
      : seconds.toFixed(1).replace(/\.0$/u, "");
  if (Number(shownSeconds) < 60) {
    return `${shownSeconds} s`;
  }
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)} min ${total % 60} s`;
}

function formatBitDepth(info) {
  if (info.bitDepth === null) {
    return info.bitsPerPixel === null
      ? null
      : localize("{0} bits per pixel", formatNumber(info.bitsPerPixel));
  }
  const depth = formatNumber(info.bitDepth);
  if (info.colorType === "Indexed") {
    return localize("{0}-bit indexed", depth);
  }
  let text = info.colorType
    ? localize("{0}-bit {1}", depth, translate(info.colorType))
    : localize("{0}-bit", depth);
  if (info.bitsPerPixel !== null && info.bitsPerPixel !== info.bitDepth) {
    text = localize(
      "{0} ({1} bits per pixel)",
      text,
      formatNumber(info.bitsPerPixel),
    );
  }
  return text;
}

function formatBytes(bytes) {
  if (bytes < 1024) {
    return localize("{0} bytes", bytes.toLocaleString(displayLocale()));
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  // Values just under 1024 would round up to "1024 KB" instead of "1 MB".
  while (Math.round(value) >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const shown = value.toLocaleString(displayLocale(), {
    maximumFractionDigits: value >= 10 ? 0 : 1,
  });
  return localize(
    "{0} ({1} bytes)",
    `${shown} ${units[unitIndex]}`,
    bytes.toLocaleString(displayLocale()),
  );
}

function formatTimestamp(date) {
  if (
    !(date instanceof Date) ||
    Number.isNaN(date.getTime()) ||
    date.getTime() <= 0
  ) {
    return null;
  }
  return new Intl.DateTimeFormat(displayLocale(), {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    second: "2-digit",
    year: "numeric",
  }).format(date);
}

// Dates and numbers follow the VS Code display language when Node supports it.
function displayLocale() {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(language()).length
      ? language()
      : undefined;
  } catch {
    return undefined;
  }
}

// Values such as the JPEG encoding or orientation come from a fixed set of
// English names, so they are looked up in the bundle like any other string.
function translate(value) {
  return value ? localize(value) : value;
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
