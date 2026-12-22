(() => {
  "use strict";

  /* Theme */

  const root = document.documentElement;
  const themeToggle = document.getElementById("themeToggle");
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");

  function readStoredTheme() {
    try {
      const value = window.localStorage.getItem("theme");
      return value === "dark" || value === "light" ? value : null;
    } catch {
      return null;
    }
  }

  function storeTheme(theme) {
    try {
      window.localStorage.setItem("theme", theme);
    } catch {
      // Storage can be blocked; the choice then lasts for this visit only.
    }
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    themeToggle.setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
  }

  let followsSystem = readStoredTheme() === null;
  applyTheme(root.dataset.theme);

  themeToggle.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    followsSystem = false;
    applyTheme(next);
    storeTheme(next);
  });

  systemDark.addEventListener("change", (event) => {
    if (followsSystem) applyTheme(event.matches ? "dark" : "light");
  });

  /* World clocks */

  const clocks = [...document.querySelectorAll("[data-time-zone]")].map((element) => {
    const timeZone = element.dataset.timeZone;
    const format = (options) => new Intl.DateTimeFormat("en-GB", { timeZone, ...options });
    return {
      time: element.querySelector("time"),
      date: element.querySelector(".clock-date"),
      offset: element.querySelector(".clock-offset"),
      timeFormat: format({ hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }),
      dateFormat: format({ weekday: "short", day: "numeric", month: "short" }),
      offsetFormat: format({ timeZoneName: "shortOffset" }),
    };
  });

  function setText(element, text) {
    if (element.textContent !== text) element.textContent = text;
  }

  function updateClocks() {
    const now = new Date();
    for (const clock of clocks) {
      setText(clock.time, clock.timeFormat.format(now));
      clock.time.dateTime = now.toISOString();
      setText(clock.date, clock.dateFormat.format(now));
      // Read from the time zone database, so daylight saving time is always right.
      const offset = clock.offsetFormat.formatToParts(now).find((part) => part.type === "timeZoneName");
      setText(clock.offset, offset.value.replace("GMT", "UTC"));
    }
  }

  let clockTimer = null;

  function runClocks(active) {
    window.clearInterval(clockTimer);
    if (!active) return;
    updateClocks();
    clockTimer = window.setInterval(updateClocks, 1000);
  }

  document.addEventListener("visibilitychange", () => runClocks(!document.hidden));
  runClocks(!document.hidden);

  /* Email dialog */

  const COPY_MESSAGE_MS = 4000;
  const emailDialog = document.getElementById("emailDialog");
  const copyStatus = document.getElementById("copyStatus");
  let copyTimer = null;

  document.getElementById("openEmail").addEventListener("click", () => {
    const address = `${emailDialog.dataset.user}@${emailDialog.dataset.host}`;
    document.getElementById("emailAddress").textContent = address;
    document.getElementById("emailApp").href = `mailto:${address}`;
    document.getElementById("emailGmail").href =
      `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(address)}`;
    copyStatus.textContent = "";
    emailDialog.showModal();
  });

  document.getElementById("closeEmail").addEventListener("click", () => emailDialog.close());
  emailDialog.addEventListener("click", (event) => {
    // Clicks on the backdrop also target the dialog element, so compare positions.
    const box = emailDialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right &&
      event.clientY >= box.top && event.clientY <= box.bottom;
    if (event.target === emailDialog && !inside) emailDialog.close();
  });

  document.getElementById("copyEmail").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById("emailAddress").textContent);
      copyStatus.textContent = "Address copied.";
    } catch {
      copyStatus.textContent = "Copying is blocked here. Select the address above instead.";
    }
    window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => {
      copyStatus.textContent = "";
    }, COPY_MESSAGE_MS);
  });
})();
