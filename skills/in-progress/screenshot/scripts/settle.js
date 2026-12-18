(async () => {
  const requested = [...document.images].filter((img) => img.loading !== "lazy" || img.currentSrc);
  const loaded = Promise.all([
    document.fonts.ready,
    ...requested.map((img) => img.decode().catch(() => {})),
  ]).then(() => "settled");
  const timeout = new Promise((resolve) => setTimeout(resolve, 10_000, "timed out"));
  return Promise.race([loaded, timeout]);
})()
