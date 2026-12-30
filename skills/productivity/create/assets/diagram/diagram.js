const ICONS = "https://cdn.jsdelivr.net/npm/lucide-static@1/icons";
const OUT = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };

const root = document.querySelector(".diagram");
const problems = [];
const style = getComputedStyle(root);
const RADIUS = parseFloat(style.getPropertyValue("--corner"));
const GAP = 6;
const HEAD = parseFloat(style.fontSize) * 0.4;

const boxOf = (measured) => {
  const box = measured.getBoundingClientRect();
  const origin = root.getBoundingClientRect();
  return {
    x: box.x - origin.x,
    y: box.y - origin.y,
    w: box.width,
    h: box.height,
  };
};

const contentBoxOf = (element) => {
  const range = document.createRange();
  range.selectNodeContents(element);
  return boxOf(range);
};

const anchor = (reference) => {
  const [, id, side, at = "0.5"] =
    reference.match(/^([\w-]+)\.(top|right|bottom|left)(?:@([\d.]+|=))?$/) ??
    [];
  const element = document.getElementById(id);
  if (!element)
    throw new Error(
      `No anchor for "${reference}". Write it as id.side, id.side@0.25, or id.side@= to line up with the other end.`,
    );
  const { x, y, w, h } = boxOf(element);
  const [dx, dy] = OUT[side];
  const level = at === "=";
  return {
    element,
    level,
    reaches: (value) =>
      dx ? value >= y && value <= y + h : value >= x && value <= x + w,
    dx,
    dy,
    x: dx ? x + (dx > 0 ? w : 0) : x + w * (level ? 0.5 : at),
    y: dy ? y + (dy > 0 ? h : 0) : y + h * (level ? 0.5 : at),
  };
};

const route = (start, end, bend) => {
  if (start.dx && end.dx) {
    const x = start.x + (end.x - start.x) * bend;
    return [start, { x, y: start.y }, { x, y: end.y }, end];
  }
  if (start.dy && end.dy) {
    const y = start.y + (end.y - start.y) * bend;
    return [start, { x: start.x, y }, { x: end.x, y }, end];
  }
  return [
    start,
    start.dx ? { x: end.x, y: start.y } : { x: start.x, y: end.y },
    end,
  ];
};

const rounded = (points) => {
  const corners = points.filter(
    (p, i) =>
      !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) > 0.5,
  );
  return corners
    .map((p, i) => {
      const before = corners[i - 1];
      const after = corners[i + 1];
      if (!before) return `M${p.x},${p.y}`;
      if (!after) return `L${p.x},${p.y}`;
      const toBefore = Math.hypot(before.x - p.x, before.y - p.y);
      const toAfter = Math.hypot(after.x - p.x, after.y - p.y);
      const r = Math.min(RADIUS, toBefore / 2, toAfter / 2);
      const near = (q, length) =>
        `${p.x + ((q.x - p.x) * r) / length},${p.y + ((q.y - p.y) * r) / length}`;
      return `L${near(before, toBefore)} Q${p.x},${p.y} ${near(after, toAfter)}`;
    })
    .join(" ");
};

const head = ({ x, y, dx, dy }, open) => {
  const wing = (side) =>
    `${x + dx * HEAD + dy * side},${y + dy * HEAD + dx * side}`;
  const spread = open ? HEAD : HEAD * 0.62;
  return `M${wing(spread)} L${x},${y} L${wing(-spread)}${open ? "" : " Z"}`;
};

const svg = (name, attributes, parent) => {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, value);
  parent.append(element);
  return element;
};

const drawWire = (wire, layer) => {
  const arrows = wire.getAttribute("arrows") ?? "end";
  const start = anchor(wire.getAttribute("from"));
  const end = anchor(wire.getAttribute("to"));
  const name = `${wire.getAttribute("from")} → ${wire.getAttribute("to")}`;
  const across = start.dx && end.dx ? "y" : start.dy && end.dy ? "x" : null;
  if (across) {
    if (start.level) start[across] = end[across];
    if (end.level) end[across] = start[across];
    for (const point of [start, end]) {
      if (point.level && !point.reaches(point[across]))
        problems.push(
          `Wire ${name} misses "${point.element.id}". Move the two into line, or drop @=`,
        );
    }
    const jog = Math.abs(start[across] - end[across]);
    if (jog < 1) end[across] = start[across];
    else if (jog < RADIUS * 2)
      problems.push(
        `Wire ${name} has a ${Math.round(jog)}px kink. End it with @= to straighten it`,
      );
  }

  const open = root.classList.contains("open");
  const pull = (point, arrow) => {
    const by = arrow || open ? GAP : 0;
    return { ...point, x: point.x + point.dx * by, y: point.y + point.dy * by };
  };
  const from = pull(start, arrows === "both" || arrows === "start");
  const to = pull(end, arrows === "both" || arrows === "end");

  const group = svg("g", { class: wire.className }, layer);
  const line = svg(
    "path",
    { d: rounded(route(from, to, Number(wire.getAttribute("bend") ?? 0.5))) },
    group,
  );
  if (arrows === "both" || arrows === "end")
    svg("path", { class: "head", d: head(to, open) }, group);
  if (arrows === "both" || arrows === "start")
    svg("path", { class: "head", d: head(from, open) }, group);

  const length = line.getTotalLength();
  const middle = line.getPointAtLength(
    length * Number(wire.getAttribute("at") ?? 0.5),
  );
  wire.style.left = `${middle.x}px`;
  wire.style.top = `${middle.y}px`;

  for (const card of root.querySelectorAll(".card, .title, .tab")) {
    if (card.contains(start.element) || card.contains(end.element)) continue;
    const { x, y, w, h } = card.matches(".title")
      ? contentBoxOf(card)
      : boxOf(card);
    for (let at = 0; at <= length; at += 4) {
      const p = line.getPointAtLength(at);
      if (p.x > x && p.x < x + w && p.y > y && p.y < y + h) {
        problems.push(
          `Wire ${name} runs through "${card.innerText.trim() || card.id}"`,
        );
        break;
      }
    }
  }
  if (wire.childElementCount) {
    const at = Number(wire.getAttribute("at") ?? 0.5);
    const label = start.dx ? wire.offsetWidth : wire.offsetHeight;
    if (Math.min(at, 1 - at) * length - label / 2 < 14) {
      problems.push(
        `The label on wire ${name} crowds one end. Widen the gap, or move it with "at"`,
      );
    }
  }
};

const overlaps = (a, b) =>
  a.x < b.x + b.w - 1 &&
  b.x < a.x + a.w - 1 &&
  a.y < b.y + b.h - 1 &&
  b.y < a.y + a.h - 1;

const isInstalled = (font) => {
  const context = document.createElement("canvas").getContext("2d");
  const widthIn = (family) => {
    context.font = `72px ${family}`;
    return context.measureText("Wire 0O mill").width;
  };
  return ["serif", "monospace"].some(
    (fallback) => widthIn(`${font}, ${fallback}`) !== widthIn(fallback),
  );
};

const COLOURS = ["blue", "green", "red", "purple", "amber"];

const check = () => {
  const spent = COLOURS.filter((colour) =>
    [...root.querySelectorAll(`.${colour}`)].some(
      (element) => !element.closest(`.zone.${colour}`),
    ),
  );
  if (spent.length > 2) {
    problems.push(
      `Uses ${spent.length} colours (${spent.join(", ")}). Keep one accent, or red and green`,
    );
  }

  const cards = [...root.querySelectorAll(".card")];
  const labels = [...root.querySelectorAll("a-wire")].filter(
    (wire) => wire.childElementCount,
  );
  const all = [...cards, ...labels];
  all.forEach((one, i) =>
    all.slice(i + 1).forEach((other) => {
      if (one.contains(other) || other.contains(one)) return;
      if (overlaps(boxOf(one), boxOf(other))) {
        problems.push(
          `"${one.innerText.trim()}" overlaps "${other.innerText.trim()}"`,
        );
      }
    }),
  );
  for (const card of cards) {
    if (
      card.scrollWidth > card.clientWidth + 1 ||
      card.scrollHeight > card.clientHeight + 1
    ) {
      problems.push(`"${card.innerText.trim()}" doesn't fit its card`);
    }
  }
  for (const zone of root.querySelectorAll(".zone")) {
    const outer = zone.getBoundingClientRect();
    for (const card of zone.querySelectorAll(".card")) {
      const inner = card.getBoundingClientRect();
      if (inner.right > outer.right + 1 || inner.bottom > outer.bottom + 1) {
        problems.push(`"${card.innerText.trim()}" spills out of its zone`);
      }
    }
  }
  for (const variable of ["--sans", "--mono"]) {
    const font = style.getPropertyValue(variable).split(",")[0].trim();
    if (!isInstalled(font)) problems.push(`Font ${font} isn't available`);
  }
};

const loadIcon = async (placeholder) => {
  const name = placeholder.dataset.icon;
  const response = await fetch(`${ICONS}/${name}.svg`);
  if (!response.ok) {
    problems.push(`No Lucide icon called "${name}"`);
    return;
  }
  placeholder.innerHTML = await response.text();
  const icon = placeholder.querySelector("svg");
  icon.setAttribute("class", `icon ${placeholder.className}`);
  placeholder.replaceWith(icon);
};

await Promise.all([...document.querySelectorAll("[data-icon]")].map(loadIcon));
await document.fonts.ready;
const wires = [...root.querySelectorAll("a-wire")];
const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg");
layer.setAttribute("class", "wires");
wires[0]?.before(layer);
for (const wire of wires) drawWire(wire, layer);
check();
window.diagramProblems = problems;
