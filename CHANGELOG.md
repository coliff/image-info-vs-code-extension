# Changelog

## 1.0.6

- Show image info instantly when switching back to a recently viewed image,
  instead of reading the file again. Changed files are still read fresh.

## 1.0.5

- Keep the panel working in Restricted Mode (untrusted workspaces).
- Wrap long EXIF values instead of letting the tables push the panel wider than
  its view.
- Format file sizes, megapixels, and nits in the VS Code display language.

## 1.0.4

- Show the correct dimensions and color type for AVIF and HEIC images with
  transparency or tiles.
- Show the correct bit depth for GIFs, including palettes set per frame.
- Label HEIF files as HEIF instead of HEIC.
- Stop the panel from changing the file's Read time when it reads the image.
- Stop the panel from flickering and re-reading the image when other tabs
  change.
- Read large JPEGs faster by skipping the image data after the metadata.
- Lower the panel's memory use while it is hidden.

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
