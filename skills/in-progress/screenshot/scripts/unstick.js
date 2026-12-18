(async () => {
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
})()
