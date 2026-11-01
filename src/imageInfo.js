"use strict";

const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const { applyExifMetadata, exifRecord, readExifTags } = require("./exif");
const {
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

const MAX_READ_BYTES = 64 * 1024 * 1024;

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

async function getImageInfo(filePath) {
  const stats = await fs.promises.stat(filePath);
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
    transfer: null,
  };

  const buffer = await readBytes(filePath, stats.size);
  const truncated = buffer.length < stats.size;
  const sniffed = sniffFormat(buffer);
  if (sniffed) {
    info.format = sniffed;
  }
  if (truncated) {
    info.note =
      "Only the first 64 MB of this file was read, so some metadata may be missing.";
  }
  if (info.format === "svg" && !truncated) {
    info.gzippedSize = zlib.gzipSync(buffer).length;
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
  if (parsed.transfer) {
    info.transfer = parsed.transfer;
  }
}

async function readBytes(filePath, size) {
  if (size <= MAX_READ_BYTES) {
    return fs.promises.readFile(filePath);
  }
  const handle = await fs.promises.open(filePath, "r");
  try {
    const buffer = Buffer.alloc(MAX_READ_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, MAX_READ_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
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
