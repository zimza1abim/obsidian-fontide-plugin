# Fontide

Give Obsidian one typeface everywhere: notes, code, menus, settings, and mobile
sidebars. Font files stay in your vault; nothing is bundled or downloaded.

[zimza1abim](https://github.com/zimza1abim) · [MIT](LICENSE) · Obsidian >= 1.7

## Features

- One global font applied to notes, code, menus, settings, and mobile sidebars.
- Synthesized bold and italic from a single font file.
- Separate body, title (H1), and menu sizes. H2–H6 step down geometrically from
  the title size to the body size.
- Font chooser with search and a live preview of every candidate in its own
  face. Up to 1,000 results; TTF, OTF, WOFF, and WOFF2.
- English and Korean weight words in file names, including attached forms
  such as `나눔고딕굵게.ttf`.
- Quick on/off switch for comparing against the default appearance.
- Recent fonts for one-click switching.
- Import fonts from this device, and reset all settings to defaults.
- English and Korean settings, search, and notices.

| Size | Range |
| --- | --- |
| Body and code | 10 to 48 px |
| Title and H1 | 12 to 72 px |
| Menus | 10 to 32 px |

Device text scaling still applies.

## Install

1. Copy `fontide/` into `<vault>/.obsidian/plugins/`.
2. Reload Obsidian and enable **Fontide** under Community plugins.
3. Open **Settings → Fontide**, point to a font folder if needed, and pick a font.

Fonts are searched in your configured folder, `fonts/`, and
`<configDir>/fonts/` (`.obsidian/fonts/` by default). The settings page has a
language switch at the top.

Turn off other font plugins and font CSS snippets before using Fontide.

## Commands

- Choose a global font
- Reload the global font
- Turn the global font on or off

## Build

```sh
npm ci
npm run build
npm test
npm run lint
```
