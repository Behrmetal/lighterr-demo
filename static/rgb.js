// Slate RGB: every element that shows the accent takes the next color of the rainbow, in page order, and again when
// the page redraws. The sidebar's tabs have theirs in style.css.
const HUES = [25, 60, 95, 150, 195, 235, 280, 330];
const ACCENTED =
  ".switch, a, .linkish, .choice button, .pills button, .picker > button, .themetile, input, select, .tbtn";
const root = document.documentElement;
function paint() {
  const on = root.dataset.theme === "slate-rgb";
  document.querySelectorAll("[data-rgb]").forEach((el) => {
    el.removeAttribute("data-rgb");
    el.style.removeProperty("--h");
  });
  if (!on) return;
  [...document.querySelectorAll(ACCENTED)]
    .filter((el) => !el.closest(".sidebar"))
    .forEach((el, i) => {
      el.setAttribute("data-rgb", "");
      el.style.setProperty("--h", HUES[i % HUES.length]);
    });
}
// Painting changes attributes only, so watching for added or removed elements doesn't see its own work.
let queued = false;
const later = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    paint();
  });
};
new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
later();
