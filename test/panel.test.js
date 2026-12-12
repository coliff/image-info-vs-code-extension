"use strict";

const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const {
  formatBitDepth,
  formatBytes,
  renderImageInfo,
  renderMessage,
} = require("../src/panel");

function sample(overrides = {}) {
  return {
    bitDepth: 8,
    bitsPerPixel: 24,
    colorType: "RGB",
    dimensionNote: null,
    dimensions: { height: 2, width: 3 },
    exif: {},
    fileName: "photo.jpg",
    filePath: "C:\\photos\\photo.jpg",
    fileSize: 1536,
    format: "jpeg",
    gzippedSize: null,
    imageCount: null,
    lastRead: new Date("2020-01-02T03:04:05Z"),
    lastWrote: new Date("2020-01-02T03:04:05Z"),
    note: null,
    ...overrides,
  };
}

describe("panel", () => {
  it("formats file sizes", () => {
    assert.equal(formatBytes(0), "0 bytes");
    assert.equal(formatBytes(512), "512 bytes");
    assert.equal(formatBytes(1024), "1 KB (1,024 bytes)");
    assert.equal(formatBytes(1536), "1.5 KB (1,536 bytes)");
    assert.equal(formatBytes(1024 * 1024), "1 MB (1,048,576 bytes)");
  });

  it("formats bit depth", () => {
    assert.equal(formatBitDepth(sample()), "8-bit RGB (24 bits per pixel)");
    assert.equal(
      formatBitDepth(
        sample({ bitDepth: 8, bitsPerPixel: 8, colorType: "Indexed" }),
      ),
      "8-bit indexed",
    );
    assert.equal(
      formatBitDepth(
        sample({ bitDepth: null, bitsPerPixel: 16, colorType: null }),
      ),
      "16 bits per pixel",
    );
    assert.equal(
      formatBitDepth(
        sample({ bitDepth: null, bitsPerPixel: null, colorType: null }),
      ),
      null,
    );
  });

  it("escapes text from the image", () => {
    const html = renderImageInfo(
      sample({
        exif: { Make: "<b>Cam</b>" },
        fileName: "<img>",
      }),
      "pics/<img>",
    );
    assert.match(html, /&lt;img&gt;/u);
    assert.doesNotMatch(html, /<img>/u);
    assert.match(html, /Make/u);
    assert.match(html, /&lt;b&gt;Cam&lt;\/b&gt;/u);
    assert.match(html, /default-src 'none'/u);
  });

  it("shows an empty state", () => {
    const html = renderMessage("Open an image to see information about it.");
    assert.match(html, /Open an image/u);
    assert.match(html, /<html lang="en">/u);
  });

  it("hides an empty EXIF section", () => {
    const html = renderImageInfo(sample({ exif: {} }));
    assert.doesNotMatch(html, /EXIF/u);
    assert.doesNotMatch(html, /No EXIF data/u);
    assert.match(html, /Bit depth/u);
  });

  it("shows EXIF rows when tags exist", () => {
    const html = renderImageInfo(sample({ exif: { Make: "TestCam" } }));
    assert.match(html, /<h2>Details<\/h2>/u);
    assert.match(html, /<section class="exif"><h2>EXIF<\/h2>/u);
    assert.match(html, /class="summary"[\s\S]*class="exif"/u);
    assert.match(html, /TestCam/u);
  });

  it("shows derived, color, and animation details", () => {
    const html = renderImageInfo(
      sample({
        animation: { durationMs: 2500, frames: 12, loops: 0 },
        chroma: "4:2:0",
        colorPrimaries: "BT.2020",
        colorProfile: "Display P3",
        created: new Date("2019-05-01T00:00:00Z"),
        dimensions: { height: 2000, width: 3000 },
        encoding: "Progressive",
        maxCll: 1000,
        maxFall: 400,
        orientation: "Rotated 90°",
        transfer: "PQ",
      }),
    );
    assert.match(html, /6 MP/u);
    assert.match(html, /3:2/u);
    assert.match(html, /Rotated 90°/u);
    assert.match(html, /Progressive/u);
    assert.match(html, /4:2:0/u);
    assert.match(html, /Display P3/u);
    assert.match(html, /BT\.2020/u);
    assert.match(html, /PQ/u);
    assert.match(html, /1,000 nits/u);
    assert.match(html, /400 nits/u);
    assert.match(html, /12 frames, 2\.5 s, forever/u);
  });

  it("lists file dates last, with Modified for the write time", () => {
    const html = renderImageInfo(sample({ created: new Date("2019-05-01") }));
    assert.match(html, /Bit depth[\s\S]*Created[\s\S]*Read[\s\S]*Modified/u);
    assert.doesNotMatch(html, /Wrote/u);
  });

  it("hides the uncompressed size unless the setting is on", () => {
    assert.doesNotMatch(renderImageInfo(sample()), /Uncompressed size/u);
    const html = renderImageInfo(sample(), undefined, {
      showUncompressedSize: true,
    });
    assert.match(html, /Uncompressed size/u);
    assert.match(html, /18 bytes/u);
  });

  it("shows an SVG preview beside the details and omits bit depth and megapixels", () => {
    const html = renderImageInfo(
      sample({
        bitDepth: null,
        bitsPerPixel: null,
        colorType: null,
        dimensions: { height: 2000, width: 3000 },
        fileName: "icon.svg",
        format: "svg",
        gzippedSize: 40,
      }),
      "icon.svg",
      { previewSrc: "data:image/svg+xml,icon" },
    );
    assert.match(html, /3000 × 2000/u);
    assert.match(html, /Gzipped size/u);
    assert.doesNotMatch(html, /Megapixels/u);
    assert.doesNotMatch(html, /Bit depth/u);
    assert.doesNotMatch(html, /EXIF/u);
    assert.match(html, /class="preview"/u);
    assert.match(html, /class="summary"/u);
    assert.match(html, /data:image\/svg\+xml/u);
  });
});

describe("panel rounding", () => {
  it("moves sizes that round to 1024 up a unit", () => {
    assert.equal(formatBytes(1024 * 1024 - 1), "1 MB (1,048,575 bytes)");
  });

  it("never shows 60 seconds in an animation length", () => {
    const html = renderImageInfo(
      sample({ animation: { durationMs: 119_600, frames: 2, loops: null } }),
    );
    assert.match(html, /2 frames, 2 min 0 s/u);
    const short = renderImageInfo(
      sample({ animation: { durationMs: 999.6, frames: 2, loops: null } }),
    );
    assert.match(short, /2 frames, 1 s/u);
  });

  it("gives fractional SVG sizes a decimal aspect ratio", () => {
    const html = renderImageInfo(
      sample({ dimensions: { height: 0.3, width: 0.5 }, format: "svg" }),
    );
    assert.doesNotMatch(html, /1:0/u);
    assert.match(html, /1\.67:1/u);
  });
});
