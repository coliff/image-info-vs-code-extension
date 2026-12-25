"use strict";

const exifr = require("exifr");

const EXIF_OPTIONS = {
  gps: true,
  icc: false,
  ifd1: false,
  ihdr: false,
  interop: true,
  iptc: true,
  jfif: true,
  makerNote: false,
  mergeOutput: true,
  reviveValues: true,
  sanitize: true,
  tiff: true,
  translateKeys: true,
  translateValues: true,
  userComment: true,
  xmp: { parse: true },
};

const HIDDEN_EXIF_KEYS = new Set([
  "BitDepth",
  "BitsPerSample",
  "ExifImageHeight",
  "ExifImageWidth",
  "ImageHeight",
  "ImageWidth",
  "Orientation",
  "PixelXDimension",
  "PixelYDimension",
  "Thumbnail",
  "bitDepth",
  "errors",
  "xmp",
]);

const WIDTH_KEYS = ["ImageWidth", "ExifImageWidth", "PixelXDimension"];
const HEIGHT_KEYS = ["ImageHeight", "ExifImageHeight", "PixelYDimension"];

async function readExifTags(buffer) {
  try {
    const tags = await exifr.parse(buffer, EXIF_OPTIONS);
    if (!tags || typeof tags !== "object" || Array.isArray(tags)) {
      return null;
    }
    return tags;
  } catch {
    return null;
  }
}

const ORIENTATION_BY_NUMBER = {
  1: null,
  2: "Flipped horizontally",
  3: "Rotated 180°",
  4: "Flipped vertically",
  5: "Flipped horizontally and rotated 270°",
  6: "Rotated 90°",
  7: "Flipped horizontally and rotated 90°",
  8: "Rotated 270°",
};

const ORIENTATION_BY_TEXT = {
  "Horizontal (normal)": null,
  "Mirror horizontal": "Flipped horizontally",
  "Mirror horizontal and rotate 270 CW":
    "Flipped horizontally and rotated 270°",
  "Mirror horizontal and rotate 90 CW": "Flipped horizontally and rotated 90°",
  "Mirror vertical": "Flipped vertically",
  "Rotate 180": "Rotated 180°",
  "Rotate 270 CW": "Rotated 270°",
  "Rotate 90 CW": "Rotated 90°",
};

function applyExifMetadata(info, tags) {
  if (!tags) {
    return;
  }
  const orientation = orientationText(tags.Orientation);
  // An AVIF or HEIC rotation box wins over the EXIF orientation.
  if (orientation && !info.orientation) {
    info.orientation = orientation;
  }
  if (!info.dimensions) {
    const width = firstNumber(tags, WIDTH_KEYS);
    const height = firstNumber(tags, HEIGHT_KEYS);
    if (width !== null && height !== null) {
      info.dimensions = { height, width };
    }
  }
  if (info.bitDepth !== null) {
    return;
  }
  const photometric = numberValue(tags.PhotometricInterpretation);
  let bitsPerSample = tags.BitsPerSample;
  // A black-and-white TIFF can leave out BitsPerSample, which then means 1.
  if (
    (bitsPerSample === undefined || bitsPerSample === null) &&
    info.format === "tiff" &&
    (photometric === 0 || photometric === 1)
  ) {
    bitsPerSample = 1;
  }
  if (bitsPerSample === undefined || bitsPerSample === null) {
    return;
  }
  const numeric = (listValues(bitsPerSample) ?? [bitsPerSample])
    .map((sample) => numberValue(sample))
    .filter((sample) => sample !== null);
  if (numeric.length === 0) {
    return;
  }
  info.bitDepth = numeric[0];
  info.bitsPerPixel = numeric.reduce((sum, sample) => sum + sample, 0);
  if (!info.colorType) {
    /*
     * A TIFF that names its photometric interpretation is never guessed from
     * the sample count, which would call Lab or YCbCr samples RGB.
     */
    info.colorType =
      info.format === "tiff" && photometric !== null
        ? tiffColorType(photometric, numeric.length)
        : colorTypeFromChannels(numeric.length);
  }
}

/*
 * TIFF says what its samples hold in PhotometricInterpretation, so four
 * samples can be CMYK rather than RGB with alpha.
 */
function tiffColorType(photometric, channels) {
  if (photometric === 0 || photometric === 1) {
    return channels === 2 ? "Grayscale + alpha" : "Grayscale";
  }
  if (photometric === 2) {
    return channels >= 4 ? "RGBA" : "RGB";
  }
  if (photometric === 3) {
    return "Indexed";
  }
  if (photometric === 5) {
    return "CMYK";
  }
  if (photometric === 6) {
    return "YCbCr";
  }
  if (photometric === 8 || photometric === 9 || photometric === 10) {
    return "Lab";
  }
  return null;
}

function exifRecord(tags) {
  if (!tags) {
    return {};
  }
  const entries = [];
  collectExif(tags, "", entries);
  entries.sort((left, right) => left.label.localeCompare(right.label, "en"));
  const record = {};
  for (const entry of entries) {
    record[entry.label] = entry.value;
  }
  return record;
}

function collectExif(value, prefix, entries) {
  for (const key of Object.keys(value)) {
    if (key === "errors" || (!prefix && HIDDEN_EXIF_KEYS.has(key))) {
      continue;
    }
    const child = value[key];
    const label = prefix ? `${prefix} ${key}` : key;
    const list = listValues(child);
    if (list) {
      const formatted = formatExifValue(list);
      if (formatted) {
        entries.push({ label, value: formatted });
      }
      continue;
    }
    if (isNestedObject(child)) {
      collectExif(child, label, entries);
      continue;
    }
    const formatted = formatExifValue(child);
    if (formatted) {
      entries.push({ label, value: formatted });
    }
  }
}

function listValues(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (
    ArrayBuffer.isView(value) &&
    !Buffer.isBuffer(value) &&
    value.length <= 8
  ) {
    return Array.from(value);
  }
  if (isArrayLike(value)) {
    return Object.values(value);
  }
  return null;
}

function isArrayLike(value) {
  if (!isNestedObject(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length > 0 && keys.every((key, index) => key === String(index));
}

function isNestedObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    !(value instanceof Date) &&
    !Buffer.isBuffer(value) &&
    !ArrayBuffer.isView(value),
  );
}

function formatExifValue(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : null;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed.startsWith("<")) {
      return null;
    }
    return trimmed.length > 300 ? `${trimmed.slice(0, 300)}…` : trimmed;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : formatExifDate(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => formatExifValue(item)).filter(Boolean);
    return parts.length ? parts.join(", ") : null;
  }
  return null;
}

function formatExifDate(date) {
  const pad = (part) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function orientationText(value) {
  if (
    typeof value === "number" &&
    Object.hasOwn(ORIENTATION_BY_NUMBER, value)
  ) {
    return ORIENTATION_BY_NUMBER[value];
  }
  if (typeof value === "string") {
    if (Object.hasOwn(ORIENTATION_BY_TEXT, value)) {
      return ORIENTATION_BY_TEXT[value];
    }
    return value;
  }
  return null;
}

function firstNumber(tags, keys) {
  for (const key of keys) {
    const value = numberValue(tags[key]);
    if (value !== null) {
      return value;
    }
  }
  return null;
}

function numberValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (
    typeof value === "string" &&
    value.trim() &&
    Number.isFinite(Number(value))
  ) {
    return Number(value);
  }
  if (Array.isArray(value) && value.length === 1) {
    return numberValue(value[0]);
  }
  return null;
}

function colorTypeFromChannels(count) {
  if (count === 1) {
    return "Grayscale";
  }
  if (count === 3) {
    return "RGB";
  }
  if (count === 4) {
    return "RGBA";
  }
  return null;
}

module.exports = {
  applyExifMetadata,
  exifRecord,
  readExifTags,
};
