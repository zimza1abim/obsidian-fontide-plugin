<div align="center">

# Fontide

**One font across all of Obsidian: notes, code, menus, and settings.**

[![Obsidian 1.7+](https://img.shields.io/badge/Obsidian-1.7%2B-7C3AED?logo=obsidian&logoColor=white)](https://community.obsidian.md/plugins/fontide)
[![Latest release](https://img.shields.io/github/v/release/zimza1abim/obsidian-fontide-plugin?color=7C3AED)](https://github.com/zimza1abim/obsidian-fontide-plugin/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/zimza1abim/obsidian-fontide-plugin/total?color=7C3AED)](https://github.com/zimza1abim/obsidian-fontide-plugin/releases)
[![MIT license](https://img.shields.io/badge/license-MIT-7C3AED)](LICENSE)

</div>

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zimza1abim/obsidian-fontide-plugin/main/docs/images/hero-dark.webp">
  <img src="docs/images/hero-light.webp" alt="Obsidian with a handwriting font applied to the file list, tabs, note, and code block">
</picture>
</p>

Pick one font file from your vault and the whole app follows. Nothing is bundled
or downloaded, and a single file is enough: Fontide makes the bold and italic
for you, or uses the real bold file when the family has one.

<table>
<tr>
<th width="33%">Georgia</th>
<th width="33%">Chalkduster</th>
<th width="33%">Trattatello</th>
</tr>
<tr>
<td>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zimza1abim/obsidian-fontide-plugin/main/docs/images/font-georgia-dark.webp">
  <img src="docs/images/font-georgia-light.webp" alt="The same note in Georgia">
</picture>
</td>
<td>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zimza1abim/obsidian-fontide-plugin/main/docs/images/font-chalkduster-dark.webp">
  <img src="docs/images/font-chalkduster-light.webp" alt="The same note in Chalkduster">
</picture>
</td>
<td>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zimza1abim/obsidian-fontide-plugin/main/docs/images/font-trattatello-dark.webp">
  <img src="docs/images/font-trattatello-light.webp" alt="The same note in Trattatello">
</picture>
</td>
</tr>
</table>

## Choose by looking

Every font in the list is shown in its own face. Type to search, and keep
hundreds of fonts if you like: files are read only as they scroll into view.
Star your favorites to keep them at the top.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zimza1abim/obsidian-fontide-plugin/main/docs/images/picker-dark.webp">
  <img src="docs/images/picker-light.webp" alt="Font picker listing each font name in its own font" width="620">
</picture>
</p>

## Everything on one page

Set the sizes, line spacing, and letter spacing and watch the preview change.
On Obsidian 1.13 and later, the settings search finds every Fontide option, in
English or Korean.

<p align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zimza1abim/obsidian-fontide-plugin/main/docs/images/settings-dark.webp">
  <img src="docs/images/settings-light.webp" alt="Fontide settings with a live preview, size sliders, and settings search results for the word bold">
</picture>
</p>

| Setting | Range | Applies to |
| --- | --- | --- |
| Body | 10–48 px | Note text and code |
| Title | 12–72 px | Note title and H1; H2–H6 step down toward the body size |
| Menu | 10–32 px | File list, menus, and settings |
| Line spacing | 1.0–2.5 | Notes |
| Letter spacing | −5% to +20% | Everywhere |

There is more on the same page:

- **Recent fonts** to switch back with one click
- **Base and bold weight**, with synthesized bold and italic you can turn off
- **Bold font file**, used when a matching one exists, such as `Maru-Bold.ttf`
  for `Maru-Regular.ttf`
- **Import** a TTF, OTF, WOFF, or WOFF2 file from your device
- **Use everywhere**, a switch for comparing with Obsidian's default look
- **English and Korean** interface

## Install

1. In Obsidian, open **Settings → Community plugins → Browse**.
2. Search for **Fontide**, then install and enable it.
3. Open **Settings → Fontide** and choose a font.

You can also start from the [plugin page](https://community.obsidian.md/plugins/fontide).

<details>
<summary>Install manually</summary>

Download `main.js`, `manifest.json`, and `styles.css` from the
[latest release](https://github.com/zimza1abim/obsidian-fontide-plugin/releases/latest) into
`<vault>/.obsidian/plugins/fontide/`, reload Obsidian, and enable **Fontide**
under Community plugins.

</details>

### Where to put fonts

Fontide looks in `fonts/`, `.obsidian/fonts/`, and the folder you set under
**Font folder**, including their subfolders. Weight words in file names are recognized in English and
Korean, including attached ones such as `나눔고딕굵게.ttf`.

> [!TIP]
> Turn off other font plugins and font CSS snippets first, so they don't
> compete with Fontide.

## Commands

| Command | What it does |
| --- | --- |
| Choose a global font | Opens the font picker |
| Reload the global font | Reads the font file again after you replace it |
| Turn the global font on or off | Switches between your font and the default |

## Development

```sh
npm ci
npm run build
npm test
npm run lint
```

## License

[MIT](LICENSE) © [zimza1abim](https://github.com/zimza1abim)
