"use strict";

const fs = require("fs/promises");
const os = require("os");
const path = require("path");

async function withTempFile(name, contents, run) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "image-info-"));
  const filePath = path.join(directory, name);
  await fs.writeFile(filePath, contents);
  try {
    await run(filePath);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

function box(type, content) {
  const out = Buffer.alloc(8 + content.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, "ascii");
  content.copy(out, 8);
  return out;
}

function fullBox(type, content) {
  const body = Buffer.alloc(4 + content.length);
  content.copy(body, 4);
  return box(type, body);
}

function png(width, height, bitDepth, colorType) {
  const buffer = Buffer.alloc(26);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer);
  buffer.writeUInt32BE(13, 8);
  buffer.write("IHDR", 12, "ascii");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  buffer[24] = bitDepth;
  buffer[25] = colorType;
  return buffer;
}

function gif(width, height) {
  const buffer = Buffer.alloc(13);
  buffer.write("GIF89a", 0, "ascii");
  buffer.writeUInt16LE(width, 6);
  buffer.writeUInt16LE(height, 8);
  buffer[10] = 0b11110111;
  return buffer;
}

function bmp(width, height, bitCount) {
  const buffer = Buffer.alloc(54);
  buffer.write("BM", 0, "ascii");
  buffer.writeUInt32LE(buffer.length, 2);
  buffer.writeUInt32LE(54, 10);
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(-height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(bitCount, 28);
  return buffer;
}

function webp(width, height, alpha) {
  const chunk = Buffer.alloc(18);
  chunk.write("VP8X", 0, "ascii");
  chunk.writeUInt32LE(10, 4);
  chunk[8] = alpha ? 0x10 : 0;
  const widthMinus = width - 1;
  const heightMinus = height - 1;
  chunk[12] = widthMinus & 0xff;
  chunk[13] = (widthMinus >> 8) & 0xff;
  chunk[14] = (widthMinus >> 16) & 0xff;
  chunk[15] = heightMinus & 0xff;
  chunk[16] = (heightMinus >> 8) & 0xff;
  chunk[17] = (heightMinus >> 16) & 0xff;
  const file = Buffer.alloc(12 + chunk.length);
  file.write("RIFF", 0, "ascii");
  file.writeUInt32LE(4 + chunk.length, 4);
  file.write("WEBP", 8, "ascii");
  chunk.copy(file, 12);
  return file;
}

function ico(entries) {
  const directory = Buffer.alloc(6 + entries.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(entries.length, 4);
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const offset = 6 + index * 16;
    directory[offset] = entry.width === 256 ? 0 : entry.width;
    directory[offset + 1] = entry.height === 256 ? 0 : entry.height;
    directory.writeUInt16LE(1, offset + 4);
    directory.writeUInt16LE(entry.bitCount, offset + 6);
  }
  return directory;
}

function avif(width, height, extra = []) {
  const dimensions = Buffer.alloc(8);
  dimensions.writeUInt32BE(width, 0);
  dimensions.writeUInt32BE(height, 4);
  const ispe = fullBox("ispe", dimensions);
  const pixi = fullBox("pixi", Buffer.from([3, 8, 8, 8]));
  const meta = fullBox(
    "meta",
    box("iprp", box("ipco", Buffer.concat([ispe, pixi, ...extra]))),
  );
  const brand = Buffer.alloc(16);
  brand.write("avif", 0, "ascii");
  brand.write("avif", 8, "ascii");
  brand.write("mif1", 12, "ascii");
  return Buffer.concat([box("ftyp", brand), meta]);
}

function jpegSegment(marker, data) {
  const segment = Buffer.alloc(4 + data.length);
  segment[0] = 0xff;
  segment[1] = marker;
  segment.writeUInt16BE(data.length + 2, 2);
  data.copy(segment, 4);
  return segment;
}

function exifTiff(make) {
  const text = `${make}\0`;
  const ifdStart = 8;
  const valueOffset = ifdStart + 2 + 12 + 4;
  const file = Buffer.alloc(valueOffset + text.length);
  file.writeUInt16LE(0x4949, 0);
  file.writeUInt16LE(42, 2);
  file.writeUInt32LE(ifdStart, 4);
  file.writeUInt16LE(1, ifdStart);
  const entry = ifdStart + 2;
  file.writeUInt16LE(0x010f, entry);
  file.writeUInt16LE(2, entry + 2);
  file.writeUInt32LE(text.length, entry + 4);
  file.writeUInt32LE(valueOffset, entry + 8);
  file.write(text, valueOffset, "ascii");
  return file;
}

function jpeg() {
  const sof = Buffer.from([
    0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00,
    0x03, 0x11, 0x00,
  ]);
  const app1 = Buffer.concat([
    Buffer.from("Exif\0\0", "ascii"),
    exifTiff("TestCam"),
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xe1, app1),
    jpegSegment(0xc0, sof),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function tiff(width, height, { photometric, samples = [8, 8, 8] } = {}) {
  const entries = [
    [0x0100, 3, 1, width],
    [0x0101, 3, 1, height],
  ];
  if (samples.length > 0) {
    entries.push([0x0102, 3, samples.length, 0]);
  }
  if (photometric !== undefined) {
    entries.push([0x0106, 3, 1, photometric]);
  }
  const ifdStart = 8;
  const samplesOffset = ifdStart + 2 + entries.length * 12 + 4;
  const file = Buffer.alloc(samplesOffset + samples.length * 2);
  file.writeUInt16LE(0x4949, 0);
  file.writeUInt16LE(42, 2);
  file.writeUInt32LE(ifdStart, 4);
  file.writeUInt16LE(entries.length, ifdStart);
  for (const [index, [tag, type, count, value]] of entries.entries()) {
    const offset = ifdStart + 2 + index * 12;
    file.writeUInt16LE(tag, offset);
    file.writeUInt16LE(type, offset + 2);
    file.writeUInt32LE(count, offset + 4);
    if (tag === 0x0102 && count > 2) {
      file.writeUInt32LE(samplesOffset, offset + 8);
    } else if (tag === 0x0102) {
      samples.forEach((sample, sampleIndex) => {
        file.writeUInt16LE(sample, offset + 8 + sampleIndex * 2);
      });
    } else {
      file.writeUInt16LE(value, offset + 8);
    }
  }
  for (const [index, sample] of samples.entries()) {
    file.writeUInt16LE(sample, samplesOffset + index * 2);
  }
  return file;
}

function svg(contents) {
  return Buffer.from(contents, "utf8");
}

function iccProfile(description) {
  const text = Buffer.from(`${description}\0`, "latin1");
  const tag = Buffer.alloc(12 + text.length);
  tag.write("desc", 0, "ascii");
  tag.writeUInt32BE(text.length, 8);
  text.copy(tag, 12);
  const table = Buffer.alloc(16);
  table.writeUInt32BE(1, 0);
  table.write("desc", 4, "ascii");
  const tagOffset = 128 + table.length;
  table.writeUInt32BE(tagOffset, 8);
  table.writeUInt32BE(tag.length, 12);
  const header = Buffer.alloc(128);
  header.write("acsp", 36, "ascii");
  const profile = Buffer.concat([header, table, tag]);
  profile.writeUInt32BE(profile.length, 0);
  return profile;
}

module.exports = {
  avif,
  bmp,
  box,
  fullBox,
  gif,
  iccProfile,
  ico,
  jpeg,
  png,
  svg,
  tiff,
  webp,
  withTempFile,
};
