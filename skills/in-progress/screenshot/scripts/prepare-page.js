const devtools = [
  "nextjs-portal",
  "astro-dev-toolbar",
  "vercel-live-feedback",
  "#nuxt-devtools-container",
  ".tsqd-parent-container",
  ".phpdebugbar",
];

addEventListener("DOMContentLoaded", () => {
  const style = document.createElement("style");
  style.textContent = `
    ${devtools.join(", ")} { display: none !important; }
    *, *::before, *::after {
      animation-delay: -1ms !important;
      animation-duration: 1ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0s !important;
      transition-delay: 0s !important;
      caret-color: transparent !important;
    }
  `;
  document.head.append(style);
});

window.__screenshot = {
  async settle() {
    const requested = [...document.images].filter((img) => img.loading !== "lazy" || img.currentSrc);
    const loaded = Promise.all([
      document.fonts.ready,
      ...requested.map((img) => img.decode().catch(() => {})),
    ]).then(() => "settled");
    const timeout = new Promise((resolve) => setTimeout(resolve, 10_000, "timed out"));
    return Promise.race([loaded, timeout]);
  },

  async unstick() {
    const step = innerHeight / 2;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    scrollTo(0, 0);
    for (const el of document.querySelectorAll("body *")) {
      const { position } = getComputedStyle(el);
      if (position === "sticky") el.style.setProperty("position", "relative", "important");
      if (position === "fixed") el.style.setProperty("position", "absolute", "important");
    }
    return "unstuck";
  },
};
