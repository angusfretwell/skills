# Documents and slides

## Typst

```bash
typst compile piece.typ piece.pdf
typst compile --ppi 96 piece.typ 'proof-{p}.png'
```

- `typst fonts` lists the fonts it can use. An unknown font is only a warning, and the text falls back to another one. For fonts outside the system folders, set `TYPST_FONT_PATHS`.
- SVGs from D2 keep their text and fonts when placed with `image()`.

## Pandoc

```bash
pandoc piece.md -o piece.docx
pandoc piece.md -o piece.pdf --pdf-engine=typst
pandoc source.docx -t gfm --extract-media=media -o source.md
```

- Style a Word file with `--reference-doc=template.docx`, a document whose styles Pandoc copies. Start one from `pandoc -o template.docx --print-default-data-file reference.docx`.
- For a proof, turn the Word file into a PDF with LibreOffice when it's installed. Otherwise tell the user you checked the content but not the layout.

## Slidev

In the deck's directory, with the slides in `slides.md`:

```bash
npm i @slidev/cli @slidev/export @slidev/theme-default playwright-chromium
npx slidev export slides.md --format png --output proof --executable-path "$(command -v google-chrome)"
npx slidev export slides.md --output piece.pdf --executable-path "$(command -v google-chrome)"
```

- Export needs `@slidev/export`, which `@slidev/cli` doesn't install.
- When colleagues must edit the deck in PowerPoint or Google Slides, make it in that format instead.
