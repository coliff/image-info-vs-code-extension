# Changelog

## 1.0.4

- Add VS Code Marketplace and Open VSX badges to the README.

## 1.0.3

- Add Open VSX Registry compatibility.

## 1.0.2

- Add French, German, Italian, and Spanish translations of the panel, command,
  and settings.
- Hide megapixels for SVG files.

## 1.0.1

- Add a Japanese translation of the panel, command, and settings.
- List the created, read, and modified times at the bottom of the details table.
- Hide the uncompressed size unless `imageInfo.showUncompressedSize` is on.
- Give the detail tables a subtle tinted background and drop shadow.
- File size optimizations.

## 1.0.0

- Show megapixels, aspect ratio, creation time, and uncompressed size.
- Show orientation, JPEG encoding, chroma subsampling, and the color profile name.
- Show animation details for GIF, APNG, and animated WebP.
- Show color primaries, transfer function, and HDR light levels for AVIF and HEIC.
- Place EXIF data beside the other details when the panel is wide enough.
- Show an SVG preview beside the image details.
- Omit the EXIF section and bit depth when an image has none.
- Show image information in a panel when an image is focused.
- Include EXIF data, dimensions, read and modified times, file size, and bit depth.
- Include the gzipped size of SVG files.
