# Accessibility Statement

Image Info aims to be usable by everyone, including people who rely on a keyboard, a screen reader, high contrast themes or zoom. Accessibility issues are treated as bugs.

## Themes and contrast

- The Image Info panel takes all of its colors and fonts from VS Code theme variables, so it follows your chosen theme, including the High Contrast Dark and High Contrast Light themes.
- Text uses the editor font family and size, so it scales with VS Code zoom and font settings.
- No information is conveyed by color alone.

## Keyboard

- The panel is a standard VS Code view, so it can be opened, focused, moved and closed with VS Code's own keyboard shortcuts and the Command Palette (**Image Info: Show Image Info**).
- When the panel opens automatically for an image, it does not take keyboard focus away from the editor.
- The panel contains no interactive controls of its own, so there is nothing that traps focus.

## Screen readers

- The panel is plain, semantic HTML with no scripts: a heading for the file name, section headings for **Details** and **EXIF**, and tables with row headers, so each value is announced with its label.
- The page declares the language of the VS Code display language, so screen readers use the right pronunciation for the translated labels (English, French, German, Italian, Japanese and Spanish).
- The SVG preview image has the file name as its alternative text.

## Known limitations

- The SVG preview is described only by its file name; the contents of the image are not described.
- Some values, such as numbers, file sizes and units, are always formatted in English, even when the labels are translated.
- Accessibility depends partly on VS Code itself. Issues in VS Code's views and webviews should be reported to the [VS Code project](https://github.com/microsoft/vscode/issues).

## Feedback

If you find a barrier when using Image Info, please get in touch via [christianoliff.com](https://christianoliff.com/). Include your operating system, VS Code version, theme and any assistive technology you use, and we will do our best to fix it.
