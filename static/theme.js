// The theme, set before the page draws so it never flashes the other one. Its own file: the page's
// Content-Security-Policy allows no inline scripts.
// The theme chosen under Settings (Slate, the default, when none or an unknown one is stored).
(function () {
  var t = "slate";
  try {
    t = localStorage.getItem("lighterr-theme") || "slate";
  } catch (e) {}
  document.documentElement.dataset.theme = /^[a-z-]+$/.test(t) ? t : "slate";
})();
