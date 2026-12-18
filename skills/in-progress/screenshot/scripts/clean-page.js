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
