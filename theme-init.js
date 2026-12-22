// Loaded without `defer` so the theme is set before first paint (no light flash in dark mode).
(() => {
  "use strict";

  let stored = null;
  try {
    stored = window.localStorage.getItem("theme");
  } catch {
    // Storage can be blocked; the system preference still applies.
  }

  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme =
    stored === "dark" || stored === "light" ? stored : systemTheme;
})();
