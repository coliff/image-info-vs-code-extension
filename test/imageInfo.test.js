"use strict";

const assert = require("node:assert/strict");
const fs = require("fs/promises");
const os = require("os");
const path = require("path");
const { describe, it } = require("node:test");
const zlib = require("zlib");

const { applyExifMetadata, exifRecord } = require("../src/exif");
const { getImageInfo, isImagePath } = require("../src/imageInfo");
const { jpeg, png, svg, tiff, withTempFile } = require("./helpers");

describe("getImageInfo", () => {
  it("recognizes image paths", () => {
    assert.equal(isImagePath("C:\\photos\\cat.PNG"), true);
    assert.equal(isImagePath("/tmp/icon.svg"), true);
    assert.equal(isImagePath("/tmp/notes.txt"), false);
  });

  it("reads a PNG file", async () => {
    const contents = png(32, 16, 8, 6);
    await withTempFile("sample.png", contents, async (filePath) => {
      const before = await fs.stat(filePath);
      const info = await getImageInfo(filePath);
      assert.equal(info.fileName, "sample.png");
      assert.equal(info.format, "png");
      assert.equal(info.fileSize, contents.length);
      assert.equal(info.gzippedSize, null);
      assert.deepEqual(info.dimensions, { height: 16, width: 32 });
      assert.equal(info.bitDepth, 8);
      assert.equal(info.bitsPerPixel, 32);
      assert.equal(info.colorType, "RGBA");
      assert.deepEqual(info.exif, {});
      assert.equal(info.created.getTime(), before.birthtime.getTime());
      assert.equal(info.lastWrote.getTime(), before.mtime.getTime());
      assert.ok(info.lastRead instanceof Date);
    });
  });

  it("reads JPEG dimensions and EXIF", async () => {
    await withTempFile("photo.jpg", jpeg(), async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.equal(info.format, "jpeg");
      assert.deepEqual(info.dimensions, { height: 2, width: 3 });
      assert.equal(info.bitDepth, 8);
      assert.equal(info.colorType, "RGB");
      assert.equal(info.encoding, "Baseline");
      assert.equal(info.chroma, "4:4:4");
      assert.equal(info.exif.Make, "TestCam");
      assert.equal(info.exif.ImageWidth, undefined);
      assert.equal(info.exif.Orientation, undefined);
    });
  });

  it("reads a JPEG larger than the first read", async () => {
    const sos = Buffer.from([0xff, 0xda, 0, 8, 1, 1, 0, 0, 0x3f, 0]);
    const scan = Buffer.alloc(3 * 1024 * 1024, 0x55);
    const contents = Buffer.concat([
      jpeg().subarray(0, -2),
      sos,
      scan,
      Buffer.from([0xff, 0xd9]),
    ]);
    await withTempFile("large.jpg", contents, async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.equal(info.fileSize, contents.length);
      assert.deepEqual(info.dimensions, { height: 2, width: 3 });
      assert.equal(info.exif.Make, "TestCam");
      assert.equal(info.note, null);
    });
  });

  it("reads TIFF dimensions and sample depth", async () => {
    await withTempFile("scan.tif", tiff(20, 10), async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.equal(info.format, "tiff");
      assert.deepEqual(info.dimensions, { height: 10, width: 20 });
      assert.equal(info.bitDepth, 8);
      assert.equal(info.bitsPerPixel, 24);
      assert.equal(info.colorType, "RGB");
    });
  });

  it("reads the TIFF color type from its photometric interpretation", async () => {
    const cases = [
      [{ photometric: 5, samples: [8, 8, 8, 8] }, "CMYK", 8, 32],
      [{ photometric: 2, samples: [8, 8, 8, 8] }, "RGBA", 8, 32],
      [{ photometric: 1, samples: [16] }, "Grayscale", 16, 16],
      [{ photometric: 1, samples: [8, 8] }, "Grayscale + alpha", 8, 16],
      [{ photometric: 3, samples: [8] }, "Indexed", 8, 8],
      [{ photometric: 0, samples: [] }, "Grayscale", 1, 1],
      [{ photometric: 6, samples: [8, 8, 8] }, "YCbCr", 8, 24],
      [{ photometric: 8, samples: [8, 8, 8] }, "Lab", 8, 24],
      [{ photometric: 32803, samples: [16] }, null, 16, 16],
      [{ samples: [8, 8, 8] }, "RGB", 8, 24],
    ];
    for (const [options, colorType, bitDepth, bitsPerPixel] of cases) {
      // Each file is checked in turn so a failure names its case.
      // eslint-disable-next-line no-await-in-loop
      await withTempFile("scan.tif", tiff(4, 2, options), async (filePath) => {
        const info = await getImageInfo(filePath);
        assert.equal(info.colorType, colorType);
        assert.equal(info.bitDepth, bitDepth);
        assert.equal(info.bitsPerPixel, bitsPerPixel);
      });
    }
  });

  it("includes the gzipped size of an SVG", async () => {
    const contents = svg(
      '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="7"></svg>\n',
    );
    await withTempFile("icon.svg", contents, async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.equal(info.format, "svg");
      assert.deepEqual(info.dimensions, { height: 7, width: 12 });
      assert.equal(info.bitDepth, null);
      assert.equal(info.gzippedSize, zlib.gzipSync(contents).length);
      assert.equal(info.svgText, contents.toString("utf8"));
      assert.deepEqual(info.exif, {});
    });
  });

  it("uses the viewBox when SVG lengths are not pixels", async () => {
    const contents = svg(
      '<svg width="100%" height="100%" viewBox="0 0 40 15"></svg>',
    );
    await withTempFile("icon.svg", contents, async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.deepEqual(info.dimensions, { height: 15, width: 40 });
      assert.equal(info.dimensionNote, "from viewBox");
    });
  });

  it("trusts the file header when the extension disagrees", async () => {
    await withTempFile("wrong.jpg", png(5, 6, 8, 2), async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.equal(info.format, "png");
      assert.deepEqual(info.dimensions, { height: 6, width: 5 });
      assert.equal(info.colorType, "RGB");
    });
  });

  it("still reports file details for a non-image", async () => {
    const contents = Buffer.from("hello");
    await withTempFile("notes.txt", contents, async (filePath) => {
      const info = await getImageInfo(filePath);
      assert.equal(info.format, null);
      assert.equal(info.fileSize, contents.length);
      assert.equal(info.dimensions, null);
      assert.deepEqual(info.exif, {});
    });
  });

  it("turns an EXIF orientation into plain language", () => {
    const info = { bitDepth: 8, dimensions: { height: 2, width: 2 } };
    applyExifMetadata(info, { Orientation: "Rotate 90 CW" });
    assert.equal(info.orientation, "Rotated 90°");
    const record = exifRecord({ Make: "TestCam", Orientation: 6 });
    assert.equal(record.Make, "TestCam");
    assert.equal(record.Orientation, undefined);
    const normal = { bitDepth: 8, dimensions: { height: 2, width: 2 } };
    applyExifMetadata(normal, { Orientation: 1 });
    assert.equal(normal.orientation, undefined);
  });

  it("rejects a missing file", async () => {
    await assert.rejects(
      () => getImageInfo(path.join(os.tmpdir(), "missing-image-info.png")),
      {
        code: "ENOENT",
      },
    );
  });

  it("rejects a directory", async () => {
    const directory = await fs.mkdtemp(
      path.join(os.tmpdir(), "image-info-dir-"),
    );
    try {
      await assert.rejects(() => getImageInfo(directory), { code: "ENOTFILE" });
    } finally {
      await fs.rm(directory, { recursive: true, force: true });
    }
  });
});
