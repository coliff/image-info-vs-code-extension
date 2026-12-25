"use strict";

const zlib = require("zlib");

const { iccDescription } = require("./icc");
const { readIsobmffInfo } = require("./isobmff");

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const PNG_COLOR = {
  0: { channels: 1, name: "Grayscale" },
  2: { channels: 3, name: "RGB" },
  3: { channels: 1, name: "Indexed" },
  4: { channels: 2, name: "Grayscale + alpha" },
  6: { channels: 4, name: "RGBA" },
};

/*
 * CSS pixels per unit for the absolute SVG lengths. Relative ones, such as em
 * and %, have no size outside a page.
 */
const SVG_UNITS = {
  "": 1,
  cm: 96 / 2.54,
  in: 96,
  mm: 96 / 25.4,
  pc: 16,
  pt: 4 / 3,
  px: 1,
};

const BMP_INFO_HEADER_SIZES = new Set([40, 52, 56, 108, 124]);

const JPEG_SOF = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);

const JPEG_ENCODING = {
  0xc0: "Baseline",
  0xc1: "Extended sequential",
  0xc2: "Progressive",
  0xc3: "Lossless",
  0xc5: "Differential sequential",
  0xc6: "Differential progressive",
  0xc7: "Differential lossless",
  0xc9: "Extended sequential",
  0xca: "Progressive",
  0xcb: "Lossless",
  0xcd: "Differential sequential",
  0xce: "Differential progressive",
  0xcf: "Differential lossless",
};

function sniffFormat(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return "png";
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    return "jpeg";
  }
  if (buffer.length >= 6) {
    const gif = buffer.toString("ascii", 0, 6);
    if (gif === "GIF87a" || gif === "GIF89a") {
      return "gif";
    }
  }
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  if (buffer.length >= 4) {
    const littleEndianTiff =
      buffer[0] === 0x49 &&
      buffer[1] === 0x49 &&
      buffer[2] === 42 &&
      buffer[3] === 0;
    const bigEndianTiff =
      buffer[0] === 0x4d &&
      buffer[1] === 0x4d &&
      buffer[2] === 0 &&
      buffer[3] === 42;
    if (littleEndianTiff || bigEndianTiff) {
      return "tiff";
    }
  }
  const isobmff = sniffIsobmff(buffer);
  if (isobmff) {
    return isobmff;
  }
  if (looksLikeSvg(buffer)) {
    return "svg";
  }
  return null;
}

function sniffIsobmff(buffer) {
  if (buffer.length < 16 || buffer.toString("ascii", 4, 8) !== "ftyp") {
    return null;
  }
  const size = Math.min(buffer.readUInt32BE(0), buffer.length);
  const brands = new Set([buffer.toString("ascii", 8, 12)]);
  for (let offset = 16; offset + 4 <= size; offset += 4) {
    brands.add(buffer.toString("ascii", offset, offset + 4));
  }
  if (brands.has("avif") || brands.has("avis")) {
    return "avif";
  }
  if (
    brands.has("heic") ||
    brands.has("heix") ||
    brands.has("hevc") ||
    brands.has("hevx")
  ) {
    return "heic";
  }
  if (brands.has("mif1") || brands.has("msf1")) {
    return "heif";
  }
  return null;
}

function looksLikeSvg(buffer) {
  const sample = buffer
    .subarray(0, Math.min(buffer.length, 512))
    .toString("utf8")
    .replace(/^\uFEFF/u, "")
    .trimStart();
  if (/^<svg[\s>]/iu.test(sample)) {
    return true;
  }
  if (sample.startsWith("<?xml") || /^<!doctype\s+svg/iu.test(sample)) {
    return /<svg[\s>]/iu.test(sample);
  }
  return false;
}

function readPngInfo(buffer) {
  if (buffer.length < 26 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null;
  }
  if (buffer.toString("ascii", 12, 16) !== "IHDR") {
    return null;
  }
  const color = PNG_COLOR[buffer.readUInt8(25)];
  const bitDepth = buffer.readUInt8(24);
  const parsed = {
    bitDepth,
    bitsPerPixel: color ? bitDepth * color.channels : null,
    colorType: color ? color.name : null,
    height: buffer.readUInt32BE(20),
    width: buffer.readUInt32BE(16),
  };
  const extras = readPngExtras(buffer);
  if (extras.animation) {
    parsed.animation = extras.animation;
  }
  if (extras.colorProfile) {
    parsed.colorProfile = extras.colorProfile;
  }
  return parsed;
}

function readJpegInfo(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }

  let frame = null;
  let invalid = false;
  const icc = { count: null, parts: [] };
  walkJpegSegments(buffer, (marker, offset, segmentLength) => {
    if (JPEG_SOF.has(marker) && frame === null) {
      if (segmentLength < 8) {
        invalid = true;
        return false;
      }
      frame = jpegFrame(buffer, marker, offset, segmentLength);
    } else if (marker === 0xe2) {
      collectJpegIcc(buffer.subarray(offset + 2, offset + segmentLength), icc);
    }
    return true;
  });

  if (invalid || frame === null) {
    return null;
  }
  const { chroma, components, encoding, ...parsed } = frame;
  parsed.bitsPerPixel = parsed.colorType ? parsed.bitDepth * components : null;
  if (encoding) {
    parsed.encoding = encoding;
  }
  if (chroma) {
    parsed.chroma = chroma;
  }
  const colorProfile = assembleJpegIcc(icc.parts, icc.count);
  if (colorProfile) {
    parsed.colorProfile = colorProfile;
  }
  return parsed;
}

function jpegFrame(buffer, marker, offset, segmentLength) {
  const components = buffer[offset + 7];
  return {
    bitDepth: buffer[offset + 2],
    chroma: jpegChroma(buffer, offset + 8, components, segmentLength - 8),
    colorType: jpegColorType(components),
    components,
    encoding: JPEG_ENCODING[marker] ?? null,
    height: buffer.readUInt16BE(offset + 3),
    width: buffer.readUInt16BE(offset + 5),
  };
}

/*
 * Calls the visitor with each marker segment before the first scan, and
 * returns the offset of the start-of-scan marker, or null when the buffer
 * ends before it. Everything the panel needs sits before the first scan.
 */
function jpegScanOffset(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return null;
  }
  return walkJpegSegments(buffer, () => true);
}

function walkJpegSegments(buffer, visitor) {
  let offset = 2;
  while (offset + 1 < buffer.length && buffer[offset] === 0xff) {
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buffer.length) {
      return null;
    }
    const marker = buffer[offset];
    offset += 1;
    if (
      marker === 0x01 ||
      marker === 0xd8 ||
      marker === 0xd9 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue;
    }
    if (offset + 2 > buffer.length) {
      return null;
    }
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      return null;
    }
    if (!visitor(marker, offset, segmentLength)) {
      return null;
    }
    if (marker === 0xda) {
      return offset - 2;
    }
    offset += segmentLength;
  }
  return null;
}

function jpegColorType(components) {
  if (components === 1) {
    return "Grayscale";
  }
  if (components === 3) {
    return "RGB";
  }
  if (components === 4) {
    return "CMYK";
  }
  return null;
}

function readGifInfo(buffer) {
  if (buffer.length < 13) {
    return null;
  }
  const header = buffer.toString("ascii", 0, 6);
  if (header !== "GIF87a" && header !== "GIF89a") {
    return null;
  }
  const packed = buffer.readUInt8(10);
  const { animation, localDepth } = readGifFrames(buffer);
  /*
   * Use the largest color table, global or per frame. The color resolution
   * field is often left at 8 bits by encoders, whatever the palettes hold,
   * so it is only a fallback for files without any table.
   */
  const globalDepth = (packed & 0x80) === 0 ? 0 : (packed & 0x07) + 1;
  const bitDepth =
    Math.max(globalDepth, localDepth) || ((packed >> 4) & 0x07) + 1;
  const parsed = {
    bitDepth,
    bitsPerPixel: bitDepth,
    colorType: "Indexed",
    height: buffer.readUInt16LE(8),
    width: buffer.readUInt16LE(6),
  };
  if (animation) {
    parsed.animation = animation;
  }
  return parsed;
}

function readBmpInfo(buffer) {
  if (buffer.length < 26 || buffer.toString("ascii", 0, 2) !== "BM") {
    return null;
  }
  const headerSize = buffer.readUInt32LE(14);
  if (headerSize === 12) {
    return {
      ...bmpDepth(buffer.readUInt16LE(24)),
      height: buffer.readUInt16LE(20),
      width: buffer.readUInt16LE(18),
    };
  }
  if (headerSize >= 40 && buffer.length >= 30) {
    return {
      ...bmpDepth(buffer.readUInt16LE(28)),
      height: Math.abs(buffer.readInt32LE(22)),
      width: Math.abs(buffer.readInt32LE(18)),
    };
  }
  return null;
}

function bmpDepth(bitCount) {
  if (bitCount === 16) {
    return { bitDepth: null, bitsPerPixel: 16, colorType: null };
  }
  if (bitCount === 24) {
    return { bitDepth: 8, bitsPerPixel: 24, colorType: "RGB" };
  }
  if (bitCount === 32) {
    return { bitDepth: 8, bitsPerPixel: 32, colorType: "RGBA" };
  }
  if (bitCount === 1 || bitCount === 4 || bitCount === 8) {
    return { bitDepth: bitCount, bitsPerPixel: bitCount, colorType: "Indexed" };
  }
  return { bitDepth: null, bitsPerPixel: bitCount || null, colorType: null };
}

function readWebpInfo(buffer) {
  if (
    buffer.length < 16 ||
    buffer.toString("ascii", 0, 4) !== "RIFF" ||
    buffer.toString("ascii", 8, 12) !== "WEBP"
  ) {
    return null;
  }

  let alpha = false;
  let colorProfile = null;
  const frameDurations = [];
  let height = null;
  let loops = null;
  let sawExtended = false;
  let width = null;
  let offset = 12;

  while (offset + 8 <= buffer.length) {
    const type = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    if (dataStart + size > buffer.length) {
      break;
    }
    if (type === "VP8X" && size >= 10) {
      sawExtended = true;
      alpha = (buffer[dataStart] & 0x10) !== 0;
      width =
        1 +
        (buffer[dataStart + 4] |
          (buffer[dataStart + 5] << 8) |
          (buffer[dataStart + 6] << 16));
      height =
        1 +
        (buffer[dataStart + 7] |
          (buffer[dataStart + 8] << 8) |
          (buffer[dataStart + 9] << 16));
    } else if (
      !sawExtended &&
      type === "VP8 " &&
      size >= 10 &&
      width === null
    ) {
      if (
        buffer[dataStart + 3] === 0x9d &&
        buffer[dataStart + 4] === 0x01 &&
        buffer[dataStart + 5] === 0x2a
      ) {
        width = buffer.readUInt16LE(dataStart + 6) & 0x3fff;
        height = buffer.readUInt16LE(dataStart + 8) & 0x3fff;
      }
    } else if (
      !sawExtended &&
      type === "VP8L" &&
      size >= 5 &&
      width === null &&
      buffer[dataStart] === 0x2f
    ) {
      const bits = buffer.readUInt32LE(dataStart + 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
      alpha = ((bits >> 28) & 1) === 1;
    } else if (type === "ANIM" && size >= 6) {
      loops = buffer.readUInt16LE(dataStart + 4);
    } else if (type === "ANMF" && size >= 16) {
      frameDurations.push(
        browserFrameMs(
          buffer[dataStart + 12] |
            (buffer[dataStart + 13] << 8) |
            (buffer[dataStart + 14] << 16),
        ),
      );
    } else if (type === "ICCP") {
      colorProfile = iccDescription(
        buffer.subarray(dataStart, dataStart + size),
      );
    }
    offset = dataStart + size + (size % 2);
  }

  if (width === null || height === null) {
    return null;
  }
  const channels = alpha ? 4 : 3;
  const parsed = {
    bitDepth: 8,
    bitsPerPixel: 8 * channels,
    colorType: alpha ? "RGBA" : "RGB",
    height,
    width,
  };
  if (frameDurations.length > 1) {
    parsed.animation = {
      durationMs: frameDurations.reduce((sum, duration) => sum + duration, 0),
      frames: frameDurations.length,
      loops,
    };
  }
  if (colorProfile) {
    parsed.colorProfile = colorProfile;
  }
  return parsed;
}

function readIcoInfo(buffer) {
  if (buffer.length < 22 || buffer.readUInt16LE(0) !== 0) {
    return null;
  }
  const type = buffer.readUInt16LE(2);
  const count = buffer.readUInt16LE(4);
  if ((type !== 1 && type !== 2) || count < 1) {
    return null;
  }

  const available = Math.min(count, Math.floor((buffer.length - 6) / 16));
  let best = null;
  for (let index = 0; index < available; index += 1) {
    const entry = 6 + index * 16;
    let width = buffer[entry] || 256;
    let height = buffer[entry + 1] || 256;
    /*
     * The directory's bit count is often 0 in icons, and in cursors the same
     * bytes hold the hotspot, so the image's own header is preferred.
     */
    let depth = type === 1 ? bmpDepth(buffer.readUInt16LE(entry + 6)) : null;
    const imageOffset = buffer.readUInt32LE(entry + 12);
    const image =
      imageOffset >= 6 + count * 16 && imageOffset < buffer.length
        ? buffer.subarray(imageOffset)
        : null;
    const png = image ? readPngInfo(image) : null;
    if (png) {
      ({ height, width } = png);
      depth = png;
    } else if (
      image &&
      image.length >= 16 &&
      BMP_INFO_HEADER_SIZES.has(image.readUInt32LE(0))
    ) {
      depth = bmpDepth(image.readUInt16LE(14));
    }
    depth ??= bmpDepth(0);
    const area = width * height;
    if (
      !best ||
      area > best.area ||
      (area === best.area &&
        (depth.bitsPerPixel ?? 0) > (best.depth.bitsPerPixel ?? 0))
    ) {
      best = { area, depth, height, width };
    }
  }
  if (!best) {
    return null;
  }
  return {
    bitDepth: best.depth.bitDepth,
    bitsPerPixel: best.depth.bitsPerPixel,
    colorType: best.depth.colorType,
    height: best.height,
    imageCount: available,
    width: best.width,
  };
}

function readSvgInfo(buffer) {
  const text = buffer.toString("utf8").replace(/^\uFEFF/u, "");
  const tag = text.match(/<svg\b(?<attributes>[^>]*)>/iu);
  if (!tag) {
    return null;
  }
  const width = svgLength(svgAttribute(tag.groups.attributes, "width"));
  const height = svgLength(svgAttribute(tag.groups.attributes, "height"));
  const size = (sizeWidth, sizeHeight, dimensionNote = null) => ({
    bitDepth: null,
    bitsPerPixel: null,
    colorType: null,
    dimensionNote,
    height: sizeHeight,
    width: sizeWidth,
  });
  if (width !== null && height !== null) {
    return size(width, height);
  }
  const viewBox = svgViewBox(svgAttribute(tag.groups.attributes, "viewBox"));
  if (!viewBox) {
    return null;
  }
  // With only one length set, browsers size the other from the viewBox ratio.
  if (width !== null) {
    return size(width, (width * viewBox.height) / viewBox.width);
  }
  if (height !== null) {
    return size((height * viewBox.width) / viewBox.height, height);
  }
  return size(viewBox.width, viewBox.height, "from viewBox");
}

function svgViewBox(value) {
  if (!value) {
    return null;
  }
  const parts = value
    .trim()
    .split(/[\s,]+/u)
    .map((part) => Number(part));
  // A viewBox with a zero or negative size is an error, and is ignored.
  if (
    parts.length !== 4 ||
    !parts.every((part) => Number.isFinite(part)) ||
    parts[2] <= 0 ||
    parts[3] <= 0
  ) {
    return null;
  }
  return { height: parts[3], width: parts[2] };
}

function svgAttribute(source, name) {
  const match = source.match(
    new RegExp(
      String.raw`(?:^|\s)${name}\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)')`,
      "iu",
    ),
  );
  if (!match) {
    return null;
  }
  return match.groups.double ?? match.groups.single ?? null;
}

function svgLength(value) {
  if (!value) {
    return null;
  }
  const match = value
    .trim()
    .match(
      /^(?<length>[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(?<unit>[a-z]*)$/iu,
    );
  const scale = match ? SVG_UNITS[match.groups.unit.toLowerCase()] : undefined;
  if (scale === undefined) {
    return null;
  }
  const number = Number(match.groups.length) * scale;
  if (!Number.isFinite(number) || number < 0) {
    return null;
  }
  return number;
}

function readPngExtras(buffer) {
  let colorProfile = null;
  let durationMs = 0;
  let frames = null;
  let loops = null;
  let sawFrameTiming = false;
  let offset = 8;
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    if (dataStart + length > buffer.length) {
      break;
    }
    const data = buffer.subarray(dataStart, dataStart + length);
    if (type === "acTL" && data.length >= 8) {
      frames = data.readUInt32BE(0);
      loops = data.readUInt32BE(4);
    } else if (type === "fcTL" && data.length >= 26) {
      const numerator = data.readUInt16BE(20);
      const denominator = data.readUInt16BE(22) || 100;
      durationMs += browserFrameMs((numerator / denominator) * 1000);
      sawFrameTiming = true;
    } else if (type === "iCCP") {
      colorProfile = readPngProfile(data);
    }
    offset = dataStart + length + 4;
  }
  return {
    animation:
      frames !== null && frames > 1
        ? {
            durationMs: sawFrameTiming ? Math.round(durationMs) : null,
            frames,
            loops,
          }
        : null,
    colorProfile,
  };
}

function readPngProfile(data) {
  const separator = data.indexOf(0);
  if (
    separator < 0 ||
    separator + 2 >= data.length ||
    data[separator + 1] !== 0
  ) {
    return null;
  }
  try {
    return iccDescription(zlib.inflateSync(data.subarray(separator + 2)));
  } catch {
    return null;
  }
}

function jpegChroma(buffer, offset, components, available) {
  if (components !== 3 || available < components * 3) {
    return null;
  }
  const sampling = [];
  for (let index = 0; index < components; index += 1) {
    const factors = buffer[offset + index * 3 + 1];
    sampling.push({ horizontal: factors >> 4, vertical: factors & 0x0f });
  }
  const [luma, blueDifference, redDifference] = sampling;
  /*
   * Only the luma factors relative to the chroma factors matter, so 2x2 for
   * every component is 4:4:4, the same as 1x1.
   */
  if (
    blueDifference.horizontal !== redDifference.horizontal ||
    blueDifference.vertical !== redDifference.vertical ||
    blueDifference.horizontal === 0 ||
    blueDifference.vertical === 0 ||
    luma.horizontal % blueDifference.horizontal !== 0 ||
    luma.vertical % blueDifference.vertical !== 0
  ) {
    return null;
  }
  const key = `${luma.horizontal / blueDifference.horizontal}x${luma.vertical / blueDifference.vertical}`;
  const known = {
    "1x1": "4:4:4",
    "1x2": "4:4:0",
    "2x1": "4:2:2",
    "2x2": "4:2:0",
    "4x1": "4:1:1",
  };
  return known[key] ?? null;
}

function collectJpegIcc(data, icc) {
  if (data.length < 14 || data.toString("ascii", 0, 12) !== "ICC_PROFILE\0") {
    return;
  }
  const sequence = data.readUInt8(12);
  const count = data.readUInt8(13);
  if (sequence < 1 || count < 1 || sequence > count) {
    return;
  }
  icc.parts[sequence] = data.subarray(14);
  icc.count = count;
}

function assembleJpegIcc(parts, count) {
  if (count === null) {
    return null;
  }
  const chunks = [];
  for (let index = 1; index <= count; index += 1) {
    if (!parts[index]) {
      return null;
    }
    chunks.push(parts[index]);
  }
  return iccDescription(Buffer.concat(chunks));
}

function readGifFrames(buffer) {
  let offset = 13;
  if ((buffer[10] & 0x80) !== 0) {
    offset += 3 * (1 << ((buffer[10] & 0x07) + 1));
  }
  let durationCs = 0;
  let frames = 0;
  let localDepth = 0;
  let loops = null;
  let pendingDelay = 0;
  let guard = 0;
  while (offset < buffer.length && guard < buffer.length) {
    guard += 1;
    const start = offset;
    const block = buffer[offset];
    if (block === 0x3b) {
      break;
    }
    if (block === 0x21) {
      if (offset + 2 > buffer.length) {
        break;
      }
      const label = buffer[offset + 1];
      offset += 2;
      if (
        label === 0xf9 &&
        offset < buffer.length &&
        buffer[offset] >= 4 &&
        offset + 4 <= buffer.length
      ) {
        pendingDelay = buffer.readUInt16LE(offset + 2);
      } else if (
        label === 0xff &&
        offset < buffer.length &&
        buffer[offset] === 11 &&
        offset + 16 <= buffer.length
      ) {
        const id = buffer.toString("ascii", offset + 1, offset + 12);
        if (
          (id === "NETSCAPE2.0" || id === "ANIMEXTS1.0") &&
          buffer[offset + 12] >= 3 &&
          buffer[offset + 13] === 1
        ) {
          loops = buffer.readUInt16LE(offset + 14);
        }
      }
      offset = skipGifSubBlocks(buffer, offset);
    } else if (block === 0x2c) {
      if (offset + 10 > buffer.length) {
        break;
      }
      const packed = buffer[offset + 9];
      offset += 10;
      if ((packed & 0x80) !== 0) {
        localDepth = Math.max(localDepth, (packed & 0x07) + 1);
        offset += 3 * (1 << ((packed & 0x07) + 1));
      }
      if (offset >= buffer.length) {
        break;
      }
      offset += 1;
      offset = skipGifSubBlocks(buffer, offset);
      frames += 1;
      durationCs += browserFrameMs(pendingDelay * 10) / 10;
      pendingDelay = 0;
    } else {
      break;
    }
    if (offset <= start) {
      break;
    }
  }
  return {
    animation:
      frames < 2
        ? null
        : { durationMs: durationCs * 10, frames, loops: gifPlays(loops) },
    localDepth,
  };
}

/*
 * Chromium plays any animation frame of 10 ms or less, in every format, for
 * 100 ms, so the total duration counts those frames the same way.
 */
function browserFrameMs(milliseconds) {
  return milliseconds <= 10 ? 100 : milliseconds;
}

/*
 * The loop extension counts repeats after the first play, and browsers play a
 * GIF without one once, so both are turned into the total number of plays.
 * Zero still means forever.
 */
function gifPlays(loops) {
  if (loops === null) {
    return 1;
  }
  return loops === 0 ? 0 : loops + 1;
}

function skipGifSubBlocks(buffer, offset) {
  let position = offset;
  while (position < buffer.length) {
    const size = buffer[position];
    position += 1;
    if (size === 0) {
      return position;
    }
    position += size;
  }
  return position;
}

function readTiffColorProfile(buffer) {
  if (buffer.length < 8) {
    return null;
  }
  const littleEndian =
    buffer[0] === 0x49 &&
    buffer[1] === 0x49 &&
    buffer[2] === 42 &&
    buffer[3] === 0;
  const bigEndian =
    buffer[0] === 0x4d &&
    buffer[1] === 0x4d &&
    buffer[2] === 0 &&
    buffer[3] === 42;
  if (!littleEndian && !bigEndian) {
    return null;
  }
  const read16 = (offset) =>
    littleEndian ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset);
  const read32 = (offset) =>
    littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
  const ifd = read32(4);
  if (ifd + 2 > buffer.length) {
    return null;
  }
  const count = read16(ifd);
  for (let index = 0; index < count; index += 1) {
    const entry = ifd + 2 + index * 12;
    if (entry + 12 > buffer.length) {
      return null;
    }
    if (read16(entry) !== 0x8773) {
      continue;
    }
    const length = read32(entry + 4);
    if (length < 132 || length > buffer.length) {
      return null;
    }
    const valueOffset = length > 4 ? read32(entry + 8) : entry + 8;
    if (valueOffset + length > buffer.length) {
      return null;
    }
    return iccDescription(buffer.subarray(valueOffset, valueOffset + length));
  }
  return null;
}

module.exports = {
  readBmpInfo,
  readGifInfo,
  readIcoInfo,
  jpegScanOffset,
  readIsobmffInfo,
  readJpegInfo,
  readPngInfo,
  readSvgInfo,
  readTiffColorProfile,
  readWebpInfo,
  sniffFormat,
};
