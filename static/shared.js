// Helpers every page uses: the API, HTML escaping, formatting and the drawing tools the pages share.
export const $ = (id) => document.getElementById(id);

// What to do when a call is refused for want of a login. The login screen registers itself here, so the helpers
// don't depend on it.
let unauthorized = () => {};
export const onUnauthorized = (handler) => (unauthorized = handler);

export const api = async (path, options = {}) => {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
    body: options.body && JSON.stringify(options.body),
  });
  if (response.status === 401 && !path.startsWith("api/v1/auth/")) unauthorized();
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).detail || response.statusText);
  return response.json();
};
export const esc = (text) =>
  String(text ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
export const fmt = (seconds) => {
  seconds = Math.max(0, Math.round(seconds || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return (hours ? hours + ":" + String(minutes).padStart(2, "0") : minutes) + ":" + String(secs).padStart(2, "0");
};
// When something happened: "Just now", "5 min ago", "2 h ago", "3 days ago".
export const ago = (ts) => {
  if (!ts) return "Never";
  const age = Date.now() / 1000 - ts;
  if (age < 60) return "Just now";
  if (age < 3600) return `${Math.round(age / 60)} min ago`;
  if (age < 86400) return `${Math.round(age / 3600)} h ago`;
  const days = Math.round(age / 86400);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
};
export const bytes = (byteCount) =>
  byteCount < 1e6
    ? `${Math.round(byteCount / 1e3)} kB`
    : byteCount < 1e9
      ? `${(byteCount / 1e6).toFixed(0)} MB`
      : `${(byteCount / 1e9).toFixed(1)} GB`;
// Milliseconds, for timing: "150 ms".
export const ms = (seconds) => `${Math.round(Math.abs(seconds) * 1000)} ms`;
// A timing offset as the Earlier and Later buttons say it: "150 ms later", or "In sync".
export const offsetText = (seconds) =>
  Math.abs(seconds) < 0.0005 ? "In sync" : `${ms(seconds)} ${seconds > 0 ? "earlier" : "later"}`;
export const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
export const css = (rgb) => "rgb(" + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(",") + ")";
export const icon = (name) => `<svg><use href="#i-${name}"/></svg>`;
export const LAMPCOL = ["#f5a524", "#5d9cec", "#5fb85f", "#e2594d", "#a98be8", "#4fc1d6", "#e8a33c", "#c0c8d6"];

export const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Scroll an element to just below the top bar and its page's toolbar, whose height differs on phones.
export function bringIntoView(el) {
  const bar = el.closest(".page")?.querySelector(".toolbar");
  const clear = (bar ? bar.getBoundingClientRect().bottom : parseFloat(cssVar("--top"))) + 16;
  window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - clear, behavior: still ? "auto" : "smooth" });
}
// What isn't there: brightness the lamps never produce (Look), colors not known yet (Queue). The darkest ground with
// faint diagonal lines, which stay put as an edge moves.
export function stripes(ctx, x0, y0, x1, y1) {
  if (x1 - x0 <= 0.5 || y1 - y0 <= 0.5) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.clip();
  ctx.fillStyle = cssVar("--deep");
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.strokeStyle = cssVar("--ink");
  ctx.globalAlpha = 0.07;
  ctx.lineWidth = 3;
  for (let x = -40; x < 2400; x += 8) {
    ctx.beginPath();
    ctx.moveTo(x, y1 + 20);
    ctx.lineTo(x + 20 + y1 - y0, y0 - 20);
    ctx.stroke();
  }
  ctx.restore();
}
// sRGB code values (0-255) to linear light.
export const LINL = Array.from({ length: 256 }, (_, code) =>
  code <= 10 ? code / 255 / 12.92 : ((code / 255 + 0.055) / 1.055) ** 2.4,
);
export const srgb = (x) => {
  x = Math.max(0, Math.min(1, x));
  return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
};
// The page's own "Are you sure?" dialog; resolves to true or false.
export function ask(title, text, yes) {
  $("asktitle").textContent = title;
  $("asktext").textContent = text;
  $("askyes").textContent = yes;
  $("ask").hidden = false;
  $("askno").focus();
  return new Promise((resolve) => {
    const done = (answer) => {
      $("ask").hidden = true;
      document.removeEventListener("keydown", onKey, true);
      resolve(answer);
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        done(false);
      }
    };
    $("askyes").onclick = () => done(true);
    $("askno").onclick = () => done(false);
    $("ask").onclick = (e) => e.target === $("ask") && done(false);
    document.addEventListener("keydown", onKey, true);
  });
}
