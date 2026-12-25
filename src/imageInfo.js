"use strict";

const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const zlib = require("zlib");

const { applyExifMetadata, exifRecord, readExifTags } = require("./exif");
const {
  jpegScanOffset,
  readBmpInfo,
  readGifInfo,
  readIcoInfo,
  readIsobmffInfo,
  readJpegInfo,
  readPngInfo,
  readSvgInfo,
  readTiffColorProfile,
  readWebpInfo,
  sniffFormat,
} = require("./formats");

const gzip = promisify(zlib.gzip);

const HEAD_BYTES = 1024 * 1024;
const MAX_READ_BYTES = 64 * 1024 * 1024;
const MAX_SVG_PREVIEW_BYTES = 2 * 1024 * 1024;

// Reading a file normally updates its access time, which the panel shows.
const READ_FLAGS = fs.constants.O_RDONLY | (fs.constants.O_NOATIME ?? 0);

const FORMAT_BY_EXTENSION = {
  avif: "avif",
  bmp: "bmp",
  cur: "cur",
  gif: "gif",
  heic: "heic",
  heif: "heif",
  ico: "ico",
  jfif: "jpeg",
  jpe: "jpeg",
  jpeg: "jpeg",
  jpg: "jpeg",
  png: "png",
  svg: "svg",
  tif: "tiff",
  tiff: "tiff",
  webp: "webp",
};

const READERS = {
  avif: readIsobmffInfo,
  bmp: readBmpInfo,
  cur: readIcoInfo,
  gif: readGifInfo,
  heic: readIsobmffInfo,
  heif: readIsobmffInfo,
  ico: readIcoInfo,
  jpeg: readJpegInfo,
  png: readPngInfo,
  svg: readSvgInfo,
  webp: readWebpInfo,
};

const EXIF_FORMATS = new Set([
  "avif",
  "heic",
  "heif",
  "jpeg",
  "png",
  "tiff",
  "webp",
]);

function isImagePath(filePath) {
  return Object.hasOwn(FORMAT_BY_EXTENSION, extensionName(filePath));
}

async function getImageInfo(filePath, knownStats) {
  const stats = knownStats ?? (await fs.promises.stat(filePath));
  if (!stats.isFile()) {
    const error = new Error("Image info is only available for files.");
    error.code = "ENOTFILE";
    throw error;
  }

  const info = {
    animation: null,
    bitDepth: null,
    bitsPerPixel: null,
    chroma: null,
    colorPrimaries: null,
    colorProfile: null,
    colorType: null,
    created: stats.birthtime,
    dimensionNote: null,
    dimensions: null,
    encoding: null,
    exif: {},
    fileName: path.basename(filePath),
    filePath,
    fileSize: stats.size,
    format: formatFromExtension(filePath),
    gzippedSize: null,
    imageCount: null,
    lastRead: stats.atime,
    lastWrote: stats.mtime,
    maxCll: null,
    maxFall: null,
    note: null,
    orientation: null,
    svgText: null,
    transfer: null,
  };

  const { buffer, truncated } = await readImageBytes(filePath, stats.size);
  const sniffed = sniffFormat(buffer);
  if (sniffed) {
    info.format = sniffed;
  }
  if (truncated) {
    info.note =
      "Only the first 64 MB of this file was read, so some metadata may be missing.";
  }
  if (info.format === "svg" && !truncated) {
    info.gzippedSize = (await gzip(buffer)).length;
    if (buffer.length <= MAX_SVG_PREVIEW_BYTES) {
      info.svgText = buffer.toString("utf8");
    }
  }

  const reader = info.format ? READERS[info.format] : undefined;
  assignParsed(info, reader ? reader(buffer) : null);
  if (!info.colorProfile && info.format === "tiff") {
    info.colorProfile = readTiffColorProfile(buffer);
  }

  if (info.format && EXIF_FORMATS.has(info.format)) {
    const tags = await readExifTags(buffer);
    applyExifMetadata(info, tags);
    info.exif = exifRecord(tags);
  }

  return info;
}

function assignParsed(info, parsed) {
  if (!parsed) {
    return;
  }
  if (typeof parsed.width === "number" && typeof parsed.height === "number") {
    info.dimensions = { height: parsed.height, width: parsed.width };
  }
  if (parsed.dimensionNote) {
    info.dimensionNote = parsed.dimensionNote;
  }
  if (parsed.animation) {
    info.animation = parsed.animation;
  }
  if (typeof parsed.bitDepth === "number") {
    info.bitDepth = parsed.bitDepth;
  }
  if (typeof parsed.bitsPerPixel === "number") {
    info.bitsPerPixel = parsed.bitsPerPixel;
  }
  if (parsed.chroma) {
    info.chroma = parsed.chroma;
  }
  if (parsed.colorPrimaries) {
    info.colorPrimaries = parsed.colorPrimaries;
  }
  if (parsed.colorProfile) {
    info.colorProfile = parsed.colorProfile;
  }
  if (parsed.colorType) {
    info.colorType = parsed.colorType;
  }
  if (parsed.encoding) {
    info.encoding = parsed.encoding;
  }
  if (typeof parsed.imageCount === "number") {
    info.imageCount = parsed.imageCount;
  }
  if (typeof parsed.maxCll === "number") {
    info.maxCll = parsed.maxCll;
  }
  if (typeof parsed.maxFall === "number") {
    info.maxFall = parsed.maxFall;
  }
  if (parsed.orientation) {
    info.orientation = parsed.orientation;
  }
  if (parsed.transfer) {
    info.transfer = parsed.transfer;
  }
}

/*
 * Reads the start of the file first. A JPEG keeps everything the panel needs
 * before its first scan, so when the scan starts within that head the rest
 * of the file is skipped. Other formats keep metadata or animation frames
 * throughout the file, so they are read in full, up to MAX_READ_BYTES.
 */
async function readImageBytes(filePath, size) {
  const handle = await openForReading(filePath);
  try {
    const head = await readAt(handle, Math.min(size, HEAD_BYTES), 0);
    if (head.length >= size || jpegScanOffset(head) !== null) {
      return { buffer: head, truncated: false };
    }
    const length = Math.min(size, MAX_READ_BYTES);
    const buffer = Buffer.alloc(length);
    head.copy(buffer);
    const rest = await readAt(
      handle,
      length - head.length,
      head.length,
      buffer.subarray(head.length),
    );
    const total = head.length + rest.length;
    // A file that shrank after it was checked ends early without being cut.
    return {
      buffer: buffer.subarray(0, total),
      truncated: total === length && length < size,
    };
  } finally {
    await handle.close();
  }
}

async function openForReading(filePath) {
  try {
    return await fs.promises.open(filePath, READ_FLAGS);
  } catch (error) {
    // O_NOATIME is only allowed for the file's owner.
    if (READ_FLAGS !== fs.constants.O_RDONLY && error?.code === "EPERM") {
      return fs.promises.open(filePath, "r");
    }
    throw error;
  }
}

async function readAt(handle, length, position, target = Buffer.alloc(length)) {
  /*
   * A single read can return fewer bytes than asked, for example on a
   * network drive, so keep reading until the range is filled or the file ends.
   */
  let filled = 0;
  while (filled < length) {
    // Each read continues where the last one stopped, so they run in order.
    // eslint-disable-next-line no-await-in-loop
    const { bytesRead } = await handle.read(
      target,
      filled,
      length - filled,
      position + filled,
    );
    if (bytesRead === 0) {
      break;
    }
    filled += bytesRead;
  }
  return target.subarray(0, filled);
}

function formatFromExtension(filePath) {
  return FORMAT_BY_EXTENSION[extensionName(filePath)] ?? null;
}

function extensionName(filePath) {
  return path.extname(filePath).slice(1).toLowerCase();
}

module.exports = {
  getImageInfo,
  isImagePath,
};
