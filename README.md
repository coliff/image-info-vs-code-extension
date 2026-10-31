# Image Info VS Code Extension

[![VS Code Marketplace version](https://img.shields.io/visual-studio-marketplace/v/coliff.image-info-vs-code-extension?label=VS%20Code%20Marketplace)](https://marketplace.visualstudio.com/items?itemName=coliff.image-info-vs-code-extension)
[![VS Code Marketplace installs](https://img.shields.io/visual-studio-marketplace/i/coliff.image-info-vs-code-extension)](https://marketplace.visualstudio.com/items?itemName=coliff.image-info-vs-code-extension)
[![VS Code Marketplace rating](https://img.shields.io/visual-studio-marketplace/r/coliff.image-info-vs-code-extension)](https://marketplace.visualstudio.com/items?itemName=coliff.image-info-vs-code-extension)
[![Open VSX version](https://img.shields.io/open-vsx/v/coliff/image-info-vs-code-extension?label=Open%20VSX)](https://open-vsx.org/extension/coliff/image-info-vs-code-extension)
[![Open VSX downloads](https://img.shields.io/open-vsx/dt/coliff/image-info-vs-code-extension)](https://open-vsx.org/extension/coliff/image-info-vs-code-extension)
[![Open VSX rating](https://img.shields.io/open-vsx/rating/coliff/image-info-vs-code-extension)](https://open-vsx.org/extension/coliff/image-info-vs-code-extension)

An image info extension for VS Code.

Opening an image shows a panel with:

- Dimensions, megapixels, and aspect ratio
- Orientation
- Created, read, and wrote times
- File size, and optionally the uncompressed size
- Gzipped size for SVG files
- Bit depth
- JPEG encoding and chroma subsampling
- Color profile, primaries, and transfer function
- HDR light levels for AVIF and HEIC
- Animation details for GIF, APNG, and animated WebP
- EXIF data

## Supported formats

AVIF, BMP, CUR, GIF, HEIC, HEIF, ICO, JPEG, PNG, SVG, TIFF, and WebP.

Bit depth is omitted when the format does not store one. SVG files include
the gzipped size and a preview beside the details, and omit megapixels. EXIF
data sits beside the other details when the panel is wide enough.

## Languages

The panel, command, and settings are available in English, French, German,
Italian, Japanese, and Spanish, and follow the VS Code display language.

## Usage

The Image Info panel opens when an image is focused. Run **Image Info: Show
Image Info** from the Command Palette to open it again.

Set `imageInfo.autoShow` to `false` to stop the panel from opening on its own.

Set `imageInfo.showUncompressedSize` to `true` to show the uncompressed size.
