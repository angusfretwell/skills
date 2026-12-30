# Graphics

## Which diagram tool

- **HTML diagram kit**, by default: anything people will look at, such as a slide, page, video or blog post. You place every shape, so it can look designed.
- **D2**: a diagram that lives beside code and changes with it, one generated from data, or a sequence diagram. Layout is automatic, and so plainer.
- **Mermaid**: a GitHub README, issue or PR, which draws the block by itself.

## HTML diagram kit

Copy [`assets/diagram/`](../assets/diagram) to your working directory, and write your diagram in place of `example.html`. Start by reading the example, and match how plain it is. Then render it at 2x, or set `SCALE=3` for print and `SCALE=0.7` for a proof at the size of a blog column:

```bash
./render.sh piece.html piece.png
```

It prints the problems it finds, such as a wire that runs through a card or a label that doesn't fit. Fix them all, then look at the PNG: it can't judge balance, spacing, or two wires that cross.

Lay the shapes out with CSS grid, in fixed pixel columns, before you draw any wires:

1. Sketch the main path as one straight line, left to right or top to bottom, and give everything else a row or column off it.
2. Put cards that connect to each other on the same row or column, so their wire is straight.
3. Between two cards, zone padding included, leave the label's width plus 50 px, or 40 px without a label.
4. Check the final text size: font size × placed width ÷ diagram width. The kit's smallest text is 13 px, and on a web page it should stay above 12 px.

Then keep it quiet. A diagram looks polished when its parts match and little stands out:

- **Colour**: start with none. Mark the one thing to find first with `.card.solid`. Add colour only when it says something the words don't: red and green when the diagram is about outcomes, or one colour per zone when the zones are what's being compared.
- **Icons**: start with none. A name beside an icon doesn't need the icon. Use one where it replaces the words, or give one to every card in a set.
- **Consistency**: one card size, one kind of zone, one gap between columns. A card that looks different has to be different in kind.
- **Wires**: draw a shared outcome once, from the zone, such as "Any step fails". Label a wire only when its ends don't explain it.

A wire bends at most twice, so it can't loop back around cards. Give a return path its own row or column, or say it in words on the last card.

| Part                            | Markup                                                                                                                                                                                         |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card                            | `.card`, plus `.start` to align left, `.dashed` for something conditional, `.solid` for the one focal point, `.square` for a lone icon, `.window` for a browser or app                         |
| Card with an icon and a note    | `.card.split`, holding an icon, a `.name` and a `.note`                                                                                                                                        |
| Zone, around related cards      | `.zone`, plus `.hatch`, `.fill` or `.dashed`                                                                                                                                                   |
| Zone heading                    | `.title`, or `.title.plain` for a large sentence-case one, or a `.pill.tag.tab` that sits on the border. Add `.middle` to centre the tab, and wire to its `id` when a wire comes in from above |
| Small label above a card's name | `.kicker`                                                                                                                                                                                      |
| Path, command or file name      | `.code`                                                                                                                                                                                        |
| Icon                            | `<i data-icon="cloud"></i>`, with any [Lucide](https://lucide.dev/icons) name                                                                                                                  |
| Colour                          | `.blue`, `.green`, `.red`, `.purple`, `.amber` or `.grey`, on a card, zone, pill or wire                                                                                                       |
| Wire                            | `<a-wire from="api.right" to="queue.left">`, with a `.pill` inside for a label, or a `.pill.dot` holding an icon. Add `.dashed` for a path taken only sometimes                                |

- A wire end is `id.side`. Add `@0.25` to move it along that side, or `@=` to line it up with the other end.
- On a wire, `arrows` is `end`, `both`, `start` or `none`. `bend` moves the corner and `at` moves the label, each from 0 to 1.
- Several wires from the same point, with the same `bend`, merge into one trunk that fans out.
- For a request and its reply, draw two wires, at `@0.2` and `@0.8`.
- Put `.beside-zone` on a card outside a zone to line it up with the bottom card inside it.
- Add a `.caption` as the last item for anything the shapes can't say, such as what dashed wires mean.
- `.diagram.open` gives line arrowheads instead of solid ones, with a gap at both ends.
- Restyle it with the variables at the top of `diagram.css`, set on `.diagram`: `--page`, `--ink`, `--line`, `--edge`, `--card`, `--zone`, `--shadow`, `--radius`, `--corner`, `--sans` and `--mono`.

## D2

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
