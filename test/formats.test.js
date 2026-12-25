"use strict";

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");
const zlib = require("zlib");

const {
  jpegScanOffset,
  readBmpInfo,
  readGifInfo,
  readIcoInfo,
  readIsobmffInfo,
  readJpegInfo,
  readPngInfo,
  readSvgInfo,
  readWebpInfo,
  sniffFormat,
} = require("../src/formats");
const {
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
  webp,
} = require("./helpers");
const { readTiffColorProfile } = require("../src/formats");

describe("image formats", () => {
  it("reads PNG dimensions and bit depth", () => {
    assert.deepEqual(readPngInfo(png(32, 16, 8, 6)), {
      bitDepth: 8,
      bitsPerPixel: 32,
      colorType: "RGBA",
      height: 16,
      width: 32,
    });
  });

  it("reads JPEG frame headers", () => {
    assert.deepEqual(readJpegInfo(jpeg()), {
      bitDepth: 8,
      bitsPerPixel: 24,
      chroma: "4:4:4",
      colorType: "RGB",
      encoding: "Baseline",
      height: 2,
      width: 3,
    });
  });

  it("reads progressive JPEG subsampling and an ICC profile", () => {
    const profile = iccProfile("Display P3");
    const sof = Buffer.from([
      0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x00,
      0x03, 0x11, 0x00,
    ]);
    const prefix = Buffer.concat([
      Buffer.from("ICC_PROFILE\0", "ascii"),
      Buffer.from([1, 1]),
      profile,
    ]);
    const file = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      jpegSegment(0xe2, prefix),
      jpegSegment(0xc2, sof),
      Buffer.from([0xff, 0xd9]),
    ]);
    assert.deepEqual(readJpegInfo(file), {
      bitDepth: 8,
      bitsPerPixel: 24,
      chroma: "4:2:0",
      colorProfile: "Display P3",
      colorType: "RGB",
      encoding: "Progressive",
      height: 2,
      width: 3,
    });
  });

  it("reads GIF screen size and indexed depth", () => {
    assert.deepEqual(readGifInfo(gif(10, 20)), {
      bitDepth: 8,
      bitsPerPixel: 8,
      colorType: "Indexed",
      height: 20,
      width: 10,
    });
  });

  it("reads GIF depth from the global color table size", () => {
    const sixteenColors = gif(4, 4);
    sixteenColors[10] = 0b11110011;
    assert.equal(readGifInfo(sixteenColors).bitDepth, 4);
    const noGlobalTable = gif(4, 4);
    noGlobalTable[10] = 0b01010000;
    assert.equal(readGifInfo(noGlobalTable).bitDepth, 6);
  });

  it("uses a larger local GIF color table for the depth", () => {
    const header = gif(1, 1);
    header[10] = 0b11110000;
    const descriptor = Buffer.alloc(10);
    descriptor[0] = 0x2c;
    descriptor.writeUInt16LE(1, 5);
    descriptor.writeUInt16LE(1, 7);
    descriptor[9] = 0b10000111;
    const file = Buffer.concat([
      header,
      Buffer.alloc(6),
      descriptor,
      Buffer.alloc(3 * 256),
      Buffer.from([0x08, 0x00, 0x3b]),
    ]);
    const info = readGifInfo(file);
    assert.equal(info.bitDepth, 8);
    assert.equal(info.bitsPerPixel, 8);
  });

  it("reads GIF animation timing and loop count", () => {
    assert.deepEqual(readGifInfo(animatedGif()).animation, {
      durationMs: 300,
      frames: 2,
      loops: 0,
    });
  });

  it("reads BMP size and bit count", () => {
    assert.deepEqual(readBmpInfo(bmp(8, 4, 24)), {
      bitDepth: 8,
      bitsPerPixel: 24,
      colorType: "RGB",
      height: 4,
      width: 8,
    });
  });

  it("reads PNG animation and an embedded color profile", () => {
    const info = readPngInfo(animatedPng(iccProfile("sRGB")));
    assert.equal(info.colorProfile, "sRGB");
    assert.deepEqual(info.animation, {
      durationMs: 1000,
      frames: 2,
      loops: 0,
    });
  });

  it("reads extended WebP canvas size", () => {
    assert.deepEqual(readWebpInfo(webp(100, 50, true)), {
      bitDepth: 8,
      bitsPerPixel: 32,
      colorType: "RGBA",
      height: 50,
      width: 100,
    });
  });

  it("reports the largest icon in a set", () => {
    assert.deepEqual(
      readIcoInfo(
        ico([
          { bitCount: 32, height: 16, width: 16 },
          { bitCount: 8, height: 32, width: 32 },
        ]),
      ),
      {
        bitDepth: 8,
        bitsPerPixel: 8,
        colorType: "Indexed",
        height: 32,
        imageCount: 2,
        width: 32,
      },
    );
  });

  it("reads animated WebP frames", () => {
    assert.deepEqual(readWebpInfo(animatedWebp()).animation, {
      durationMs: 250,
      frames: 2,
      loops: 0,
    });
  });

  it("reads AVIF size and channel depth", () => {
    assert.deepEqual(readIsobmffInfo(avif(640, 480)), {
      bitDepth: 8,
      bitsPerPixel: 24,
      colorType: "RGB",
      height: 480,
      width: 640,
    });
  });

  it("reads the primary AVIF item, not its alpha plane or tiles", () => {
    const primary = Buffer.from([0, 0, 0, 0, 0, 1]);
    // Item 1 uses properties 1 and 2; item 2 (alpha) uses 3 and 4.
    const associations = Buffer.from([
      0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 2, 0x81, 0x82, 0, 2, 2, 0x83, 0x84,
    ]);
    const properties = [
      ispe(4032, 3024),
      fullBox("pixi", Buffer.from([3, 10, 10, 10])),
      ispe(8000, 8000),
      fullBox("pixi", Buffer.from([1, 8])),
    ];
    const file = isoFile([
      box("pitm", primary),
      box(
        "iprp",
        Buffer.concat([
          box("ipco", Buffer.concat(properties)),
          box("ipma", associations),
        ]),
      ),
    ]);
    assert.deepEqual(readIsobmffInfo(file), {
      bitDepth: 10,
      bitsPerPixel: 30,
      colorType: "RGB",
      height: 3024,
      width: 4032,
    });
  });

  it("combines AVIF item associations split across ipma boxes", () => {
    const file = isoFile([
      box("pitm", Buffer.from([0, 0, 0, 0, 0, 1])),
      box(
        "iprp",
        Buffer.concat([
          box(
            "ipco",
            Buffer.concat([
              ispe(640, 480),
              fullBox("pixi", Buffer.from([3, 8, 8, 8])),
            ]),
          ),
          box("ipma", Buffer.from([0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0x81])),
          box(
            "ipma",
            Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0x80, 0x02]),
          ),
        ]),
      ),
    ]);
    assert.deepEqual(readIsobmffInfo(file), {
      bitDepth: 8,
      bitsPerPixel: 24,
      colorType: "RGB",
      height: 480,
      width: 640,
    });
  });

  it("falls back to the largest AVIF size without item associations", () => {
    const file = isoFile([
      box(
        "iprp",
        box(
          "ipco",
          Buffer.concat([
            ispe(4032, 3024),
            fullBox("pixi", Buffer.from([3, 8, 8, 8])),
            ispe(512, 512),
            fullBox("pixi", Buffer.from([1, 8])),
          ]),
        ),
      ),
    ]);
    const info = readIsobmffInfo(file);
    assert.deepEqual([info.width, info.height], [4032, 3024]);
    assert.equal(info.colorType, "RGB");
  });

  it("reads AVIF HDR color and light levels", () => {
    const colr = Buffer.alloc(11);
    colr.write("nclx", 0, "ascii");
    colr.writeUInt16BE(9, 4);
    colr.writeUInt16BE(16, 6);
    colr.writeUInt16BE(9, 8);
    const light = Buffer.alloc(4);
    light.writeUInt16BE(1000, 0);
    light.writeUInt16BE(400, 2);
    const info = readIsobmffInfo(
      avif(64, 64, [box("colr", colr), box("clli", light)]),
    );
    assert.equal(info.colorPrimaries, "BT.2020");
    assert.equal(info.transfer, "PQ");
    assert.equal(info.maxCll, 1000);
    assert.equal(info.maxFall, 400);
  });

  it("reads a TIFF color profile name", () => {
    const profile = iccProfile("Adobe RGB");
    assert.equal(readTiffColorProfile(tiffWithProfile(profile)), "Adobe RGB");
  });

  it("reads SVG lengths and falls back to the viewBox", () => {
    assert.deepEqual(
      readSvgInfo(
        svg('<svg width="12px" height="7" viewBox="0 0 120 70"></svg>'),
      ),
      {
        bitDepth: null,
        bitsPerPixel: null,
        colorType: null,
        dimensionNote: null,
        height: 7,
        width: 12,
      },
    );
    assert.deepEqual(
      readSvgInfo(
        svg("<svg width='100%' height='100%' viewBox='0 0 40 15'></svg>"),
      ),
      {
        bitDepth: null,
        bitsPerPixel: null,
        colorType: null,
        dimensionNote: "from viewBox",
        height: 15,
        width: 40,
      },
    );
  });

  it("sniffs the format from the file header", () => {
    assert.equal(sniffFormat(png(1, 1, 8, 2)), "png");
    assert.equal(sniffFormat(jpeg()), "jpeg");
    assert.equal(sniffFormat(gif(1, 1)), "gif");
    assert.equal(sniffFormat(webp(2, 2, false)), "webp");
    assert.equal(sniffFormat(avif(2, 2)), "avif");
    assert.equal(sniffFormat(svg("<svg></svg>")), "svg");
  });

  it("tells HEIC apart from other HEIF files", () => {
    assert.equal(sniffFormat(isoFile([], ["heic", "mif1", "heic"])), "heic");
    assert.equal(sniffFormat(isoFile([], ["mif1", "mif1", "miaf"])), "heif");
  });

  it("finds where a JPEG's first scan starts", () => {
    const sos = jpegSegment(0xda, Buffer.from([1, 1, 0, 0, 0x3f, 0]));
    const header = jpeg().subarray(0, -2);
    const file = Buffer.concat([header, sos, Buffer.alloc(32)]);
    assert.equal(jpegScanOffset(file), header.length);
    assert.equal(jpegScanOffset(header), null);
    assert.equal(jpegScanOffset(png(1, 1, 8, 2)), null);
  });
});

function jpegSegment(marker, data) {
  const segment = Buffer.alloc(4 + data.length);
  segment[0] = 0xff;
  segment[1] = marker;
  segment.writeUInt16BE(data.length + 2, 2);
  data.copy(segment, 4);
  return segment;
}

function pngChunk(type, data) {
  const chunk = Buffer.alloc(12 + data.length);
  chunk.writeUInt32BE(data.length, 0);
  chunk.write(type, 4, "ascii");
  data.copy(chunk, 8);
  return chunk;
}

function animatedPng(profile, delay = [1, 2]) {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 2;
  const control = Buffer.alloc(8);
  control.writeUInt32BE(2, 0);
  const frame = Buffer.alloc(26);
  frame.writeUInt32BE(2, 4);
  frame.writeUInt32BE(2, 8);
  frame.writeUInt16BE(delay[0], 20);
  frame.writeUInt16BE(delay[1], 22);
  const second = Buffer.from(frame);
  second.writeUInt32BE(1, 0);
  const keyword = Buffer.from("sRGB\0\0", "ascii");
  const profileChunk = Buffer.concat([keyword, zlib.deflateSync(profile)]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("acTL", control),
    pngChunk("fcTL", frame),
    pngChunk("fcTL", second),
    pngChunk("iCCP", profileChunk),
  ]);
}

function animatedGif() {
  const header = Buffer.alloc(13);
  header.write("GIF89a", 0, "ascii");
  header.writeUInt16LE(1, 6);
  header.writeUInt16LE(1, 8);
  const loop = Buffer.concat([
    Buffer.from([0x21, 0xff, 0x0b]),
    Buffer.from("NETSCAPE2.0", "ascii"),
    Buffer.from([0x03, 0x01, 0x00, 0x00, 0x00]),
  ]);
  return Buffer.concat([
    header,
    loop,
    gifFrame(10),
    gifFrame(20),
    Buffer.from([0x3b]),
  ]);
}

function gifFrame(delay) {
  return Buffer.concat([
    Buffer.from([
      0x21,
      0xf9,
      0x04,
      0x00,
      delay & 0xff,
      (delay >> 8) & 0xff,
      0x00,
      0x00,
    ]),
    Buffer.from([
      0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02,
      0x4c, 0x01, 0x00,
    ]),
  ]);
}

function webpChunk(type, data) {
  const chunk = Buffer.alloc(8 + data.length + (data.length % 2));
  chunk.write(type, 0, "ascii");
  chunk.writeUInt32LE(data.length, 4);
  data.copy(chunk, 8);
  return chunk;
}

function animatedWebp(durations = [100, 150]) {
  const extended = Buffer.alloc(10);
  extended[0] = 0x02;
  extended[4] = 1;
  extended[7] = 1;
  const animation = Buffer.alloc(6);
  const frames = durations.map((duration) => {
    const frame = Buffer.alloc(16);
    frame[12] = duration;
    return webpChunk("ANMF", frame);
  });
  const chunks = Buffer.concat([
    webpChunk("VP8X", extended),
    webpChunk("ANIM", animation),
    ...frames,
  ]);
  const file = Buffer.alloc(12 + chunks.length);
  file.write("RIFF", 0, "ascii");
  file.writeUInt32LE(4 + chunks.length, 4);
  file.write("WEBP", 8, "ascii");
  chunks.copy(file, 12);
  return file;
}

function tiffWithProfile(profile) {
  const ifdStart = 8;
  const profileOffset = ifdStart + 2 + 12 + 4;
  const file = Buffer.alloc(profileOffset + profile.length);
  file.writeUInt16LE(0x4949, 0);
  file.writeUInt16LE(42, 2);
  file.writeUInt32LE(ifdStart, 4);
  file.writeUInt16LE(1, ifdStart);
  const entry = ifdStart + 2;
  file.writeUInt16LE(0x8773, entry);
  file.writeUInt16LE(7, entry + 2);
  file.writeUInt32LE(profile.length, entry + 4);
  file.writeUInt32LE(profileOffset, entry + 8);
  profile.copy(file, profileOffset);
  return file;
}

function ispe(width, height) {
  const dimensions = Buffer.alloc(8);
  dimensions.writeUInt32BE(width, 0);
  dimensions.writeUInt32BE(height, 4);
  return fullBox("ispe", dimensions);
}

function isoFile(metaChildren, brands = ["avif", "avif", "mif1"]) {
  const [major, ...compatible] = brands;
  const brand = Buffer.alloc(8 + compatible.length * 4);
  brand.write(major, 0, "ascii");
  compatible.forEach((name, index) => {
    brand.write(name, 8 + index * 4, "ascii");
  });
  return Buffer.concat([
    box("ftyp", brand),
    fullBox("meta", Buffer.concat(metaChildren)),
  ]);
}

describe("icons, cursors and GIF loops", () => {
  function iconFile(type, entries) {
    const directory = ico(entries.map((entry) => entry.directory));
    directory.writeUInt16LE(type, 2);
    const images = [];
    let offset = directory.length;
    entries.forEach((entry, index) => {
      directory.writeUInt32LE(entry.image.length, 6 + index * 16 + 8);
      directory.writeUInt32LE(offset, 6 + index * 16 + 12);
      images.push(entry.image);
      offset += entry.image.length;
    });
    return Buffer.concat([directory, ...images]);
  }

  function bitmapHeader(width, height, bitCount) {
    return bmp(width, height, bitCount).subarray(14);
  }

  it("reads a cursor's bit depth from its bitmap, not its hotspot", () => {
    const info = readIcoInfo(
      iconFile(2, [
        {
          directory: { bitCount: 15, height: 32, width: 32 },
          image: bitmapHeader(32, 64, 32),
        },
      ]),
    );
    assert.equal(info.bitDepth, 8);
    assert.equal(info.bitsPerPixel, 32);
    assert.equal(info.colorType, "RGBA");
  });

  it("reads an icon's bit depth from its bitmap when the directory has none", () => {
    const info = readIcoInfo(
      iconFile(1, [
        {
          directory: { bitCount: 0, height: 16, width: 16 },
          image: bitmapHeader(16, 32, 4),
        },
      ]),
    );
    assert.equal(info.bitDepth, 4);
    assert.equal(info.colorType, "Indexed");
  });

  it("reads embedded PNG icons whatever the directory bit count", () => {
    const info = readIcoInfo(
      iconFile(1, [
        {
          directory: { bitCount: 32, height: 256, width: 256 },
          image: png(512, 512, 8, 6),
        },
      ]),
    );
    assert.equal(info.width, 512);
    assert.equal(info.height, 512);
  });

  it("prefers the deeper icon of two the same size", () => {
    const info = readIcoInfo(
      iconFile(1, [
        {
          directory: { bitCount: 8, height: 32, width: 32 },
          image: bitmapHeader(32, 64, 8),
        },
        {
          directory: { bitCount: 32, height: 32, width: 32 },
          image: bitmapHeader(32, 64, 32),
        },
      ]),
    );
    assert.equal(info.bitsPerPixel, 32);
  });

  function loopingGif(loopBlock, delays) {
    const header = Buffer.alloc(13);
    header.write("GIF89a", 0, "ascii");
    header.writeUInt16LE(1, 6);
    header.writeUInt16LE(1, 8);
    return Buffer.concat([
      header,
      loopBlock,
      ...delays.map((delay) => gifFrame(delay)),
      Buffer.from([0x3b]),
    ]);
  }

  function netscape(count) {
    return Buffer.concat([
      Buffer.from([0x21, 0xff, 0x0b]),
      Buffer.from("NETSCAPE2.0", "ascii"),
      Buffer.from([0x03, 0x01, count & 0xff, count >> 8, 0x00]),
    ]);
  }

  it("counts GIF loops as browsers play them", () => {
    assert.equal(
      readGifInfo(loopingGif(netscape(1), [10, 10])).animation.loops,
      2,
    );
    assert.equal(
      readGifInfo(loopingGif(netscape(0), [10, 10])).animation.loops,
      0,
    );
    assert.equal(
      readGifInfo(loopingGif(Buffer.alloc(0), [10, 10])).animation.loops,
      1,
    );
  });

  it("times GIF frames of 0 or 1 centisecond at 100 ms", () => {
    assert.equal(
      readGifInfo(loopingGif(netscape(0), [0, 1])).animation.durationMs,
      200,
    );
  });

  it("names the AVIF rotation box as the orientation", () => {
    const irot = box("irot", Buffer.from([3]));
    assert.equal(
      readIsobmffInfo(avif(640, 480, [irot])).orientation,
      "Rotated 90°",
    );
    const imir = box("imir", Buffer.from([0]));
    assert.equal(
      readIsobmffInfo(avif(640, 480, [imir])).orientation,
      "Flipped horizontally",
    );
    assert.equal(
      readIsobmffInfo(avif(640, 480, [irot, imir])).orientation,
      undefined,
    );
  });
});

describe("animation timing, SVG sizes and JPEG subsampling", () => {
  it("times WebP and APNG frames of 10 ms or less at 100 ms", () => {
    assert.equal(
      readWebpInfo(animatedWebp([0, 10, 11])).animation.durationMs,
      211,
    );
    assert.equal(
      readPngInfo(animatedPng(iccProfile("sRGB"), [1, 200])).animation
        .durationMs,
      200,
    );
    assert.equal(
      readPngInfo(animatedPng(iccProfile("sRGB"), [0, 0])).animation.durationMs,
      200,
    );
  });

  it("sizes an SVG with one length from its viewBox ratio", () => {
    const width = readSvgInfo(svg('<svg width="200" viewBox="0 0 100 50">'));
    assert.equal(width.width, 200);
    assert.equal(width.height, 100);
    assert.equal(width.dimensionNote, null);
    const height = readSvgInfo(svg('<svg height="30" viewBox="0 0 40 15">'));
    assert.equal(height.width, 80);
    assert.equal(height.height, 30);
  });

  it("converts absolute SVG units to pixels", () => {
    const info = readSvgInfo(svg('<svg width="1in" height="72pt">'));
    assert.equal(info.width, 96);
    assert.equal(info.height, 96);
    const metric = readSvgInfo(svg('<svg width="2.54cm" height="1e1mm">'));
    assert.equal(metric.width, 96);
    assert.ok(Math.abs(metric.height - 37.795) < 0.001);
    assert.equal(
      readSvgInfo(svg('<svg width="2em" height="2em" viewBox="0 0 8 4">'))
        .dimensionNote,
      "from viewBox",
    );
  });

  it("ignores an SVG viewBox with no area", () => {
    assert.equal(readSvgInfo(svg('<svg viewBox="0 0 0 10">')), null);
    assert.equal(readSvgInfo(svg('<svg width="5" viewBox="0 0 -4 2">')), null);
  });

  it("names JPEG subsampling written with larger factors", () => {
    const frame = (factors) =>
      Buffer.concat([
        Buffer.from([0xff, 0xd8]),
        jpegSegment(
          0xc0,
          Buffer.from([
            0x08,
            0x00,
            0x02,
            0x00,
            0x03,
            0x03,
            0x01,
            factors[0],
            0x00,
            0x02,
            factors[1],
            0x00,
            0x03,
            factors[2],
            0x00,
          ]),
        ),
      ]);
    assert.equal(readJpegInfo(frame([0x22, 0x22, 0x22])).chroma, "4:4:4");
    assert.equal(readJpegInfo(frame([0x42, 0x22, 0x22])).chroma, "4:2:2");
    assert.equal(readJpegInfo(frame([0x22, 0x11, 0x11])).chroma, "4:2:0");
    assert.equal(readJpegInfo(frame([0x22, 0x21, 0x11])).chroma, undefined);
  });
});
