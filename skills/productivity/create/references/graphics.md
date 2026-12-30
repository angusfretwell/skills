# Graphics

## Diagrams with D2

Copy [`house.d2`](../assets/house.d2) beside the diagram and start from it. It sets a quiet greyscale theme, so the few shapes you give a class stand out. For a project with its own brand, change the colours in the copy.

```d2
...@house
direction: right
shop: Storefront {
  web: Web app
  api: Orders API { class: focus }
}
ledger: Ledger { shape: cylinder; class: soft }
shop.web -> shop.api: places order
shop.api -> ledger: records payment
```

```bash
font=$(fc-match -f '%{file}' 'Geist:variable=true')
d2 --font-regular "$font" --font-semibold "$font" --font-bold "$font" piece.d2 piece.svg
```

- Give `focus` to the one shape the diagram is about, `soft` to stores and queues, and `quiet` to anything outside the system.
- Fit the shape to its space with `direction` and the layout engine. `right` with ELK, the theme's default, makes a wide strip. `--layout tala` comes out nearly square. When neither fits, place shapes by hand: TALA takes `top`, `left`, `width` and `height` on a shape, as positive numbers.
- Work out how big the labels will be before you place a diagram on a page or slide: label size × placed width ÷ SVG width. The theme's labels are 14 px, so a 1,000 px diagram across an A4 page prints them at about 7 pt. Make the diagram narrower or the labels bigger.
- Set `vars.d2-config.pad: 0` for a diagram inside a document, so it lines up with the text.
- Keep a diagram under about 12 shapes. Past that, split it by question.
- Export PNGs from D2 itself, with `piece.png` as the output. resvg can't read the fonts D2 embeds, so it drops every label and only prints a warning.
- `--font-*` takes `.ttf` files only.
- In a GitHub README, issue or PR, use a Mermaid block instead, which GitHub draws by itself.

## Vector art

Write simple SVGs by hand, and convert them:

```bash
resvg --zoom 2 piece.svg piece.png && oxipng -o 4 piece.png
inkscape piece.svg --export-type=pdf --export-text-to-path --export-filename=piece.pdf
```

- Use Inkscape to turn text into outlines before you send a logo to anyone, and for boolean operations on paths, through `--actions`.
- Proof an icon at 16, 32 and 512 px.

## Background removal

```bash
uvx --python 3.13 --with 'numpy<2.4' --from 'rembg[cpu,cli]' rembg i -m isnet-general-use in.png out.png
```

- Name the model. The default, BRIA RMBG, has a licence that limits commercial use.
- The `numpy` limit avoids a crash on start with newer versions.
- Proof the cut-out on both a dark and a light background, where leftover edges show.
