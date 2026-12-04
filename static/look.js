// The Adjustments page: the look's sliders, drawn as what they do, and the switches still being decided.
import { $, api, cssVar, esc, icon, LINL, srgb, stripes } from "./shared.js";

// The light range's ends are perceived brightness (the cube root of a share of the lamps' light), shown as such, so the
// number moves evenly with the handle.
const lightPct = (v) => (v <= 0.001 ? "Lowest" : Math.round(v * 100) + "%");
// --- the look's rows drawn as what they do: canvases at their own size, redrawn when their settings change ---
function canvasFor(id) {
  const canvas = $(id);
  if (!canvas || !canvas.clientWidth) return null;
  const ratio = devicePixelRatio || 1;
  const W = canvas.clientWidth;
  const H = canvas.clientHeight;
  canvas.width = Math.round(W * ratio);
  canvas.height = Math.round(H * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  // X: along a slider's travel, inset by the thumb's radius at either end
  return { ctx, W, H, X: (p) => 8 + p * (W - 16) };
}
const grayOf = (light) => {
  const v = Math.round(255 * srgb(light));
  return `rgb(${v}, ${v}, ${v})`;
};
// Color: a rainbow pill as saturated as the setting makes the lamps' colors.
function drawColor() {
  const c = canvasFor("c_intensity");
  if (!c) return;
  const saturation = Math.min(100, 60 * +pend.intensity);
  for (let i = 0; i <= 200; i++) {
    c.ctx.fillStyle = `hsl(${(i / 200) * 360}, ${saturation}%, 50%)`;
    c.ctx.fillRect((i / 200) * c.W, c.H / 2 - 3, c.W / 200 + 1, 6);
  }
  c.ctx.globalCompositeOperation = "destination-in";
  c.ctx.beginPath();
  c.ctx.roundRect(0, c.H / 2 - 3, c.W, 6, 3);
  c.ctx.fill();
  c.ctx.globalCompositeOperation = "source-over";
}
// Ambient brightness match is how much of each shot's ambient light reaches every lamp (look._with_fill; 1 as
// measured). Shown as three lamps of a lit room (the scene's light over 0.6 of the picture) beside a dark, a moderate
// and a bright part of the picture, each bar filled black to yellow as far as its lamp's brightness. The slider moves
// on a scale where equal moves look alike (AMBIENT_SCALE) and lands on the default when near it.
const AMBIENT_MAX = 6;
const AMBIENT_SCALE = 8;
const ambientT = (m) => Math.log(1 + m * AMBIENT_SCALE) / Math.log(1 + AMBIENT_MAX * AMBIENT_SCALE);
const ambientM = (t) => (Math.exp(t * Math.log(1 + AMBIENT_MAX * AMBIENT_SCALE)) - 1) / AMBIENT_SCALE;
const AMBIENT_SNAP = 0.025; // how near the default's place (as a share of the slider) lands on it
const ambientRatio = (m) => {
  if (m <= 1e-3) return "Like the picture";
  const fill = (m * 0.6) / 0.4;
  return `${((1 + fill / 2) / (fill / 2)).toFixed(1)} : 1 at most`;
};
function drawAmbient() {
  const c = canvasFor("c_ambient_brightness");
  if (!c) return;
  const sides = [0.02, 0.25, 1];
  const mean = sides.reduce((a, b) => a + b) / sides.length;
  const fill = (+pend.ambient_brightness * 0.6) / 0.4;
  const lamps = sides.map((side) => side + fill * mean);
  const top = Math.max(...lamps);
  const yellow = [0xf5, 0xa5, 0x24].map((code) => LINL[code]);
  const h = 12;
  const x0 = 70;
  const w = c.W - x0;
  c.ctx.font = "11px Inter, system-ui, sans-serif";
  c.ctx.textAlign = "left";
  ["Dark", "Moderate", "Bright"].forEach((name, i) => {
    const y = i * 24 + 3;
    const seen = Math.cbrt(lamps[i] / top); // as bright as it looks next to the brightest
    c.ctx.fillStyle = cssVar("--ink-muted");
    c.ctx.fillText(name, 0, y + h - 2);
    c.ctx.save();
    c.ctx.beginPath();
    c.ctx.roundRect(x0, y, w, h, h / 2);
    c.ctx.clip();
    stripes(c.ctx, x0, y, x0 + w, y + h);
    c.ctx.beginPath();
    c.ctx.roundRect(x0, y, Math.max(h, w * seen), h, h / 2);
    c.ctx.clip();
    const gradient = c.ctx.createLinearGradient(x0, 0, x0 + w, 0);
    for (let j = 0; j <= 10; j++) {
      const light = (j / 10) ** 3;
      gradient.addColorStop(j / 10, `rgb(${yellow.map((v) => Math.round(255 * srgb(v * light)))})`);
    }
    c.ctx.fillStyle = gradient;
    c.ctx.fillRect(x0, y, w, h);
    c.ctx.restore();
  });
}
// Light range: the picture's brightness (top) squeezed into the lamps' range (bottom), both in brightness as seen (the
// scale the range squeezes evenly, so the lines stay evenly spaced). Off is a black swatch of its own, where black in
// the picture goes (dashed); brightness the lamps never produce is striped. The thumbs ride the lamps' bar, after
// room for the swatch (RANGE_START, the inputs' offset in style.css).
const RANGE_START = 18;
let rangeBar = null; // the lamps' bar's scale as last drawn, for dragging the band between the thumbs
function drawRange() {
  const c = canvasFor("c_light_low");
  if (!c) return;
  const band = 10;
  const bottom = c.H - 13;
  const low = +pend.light_low;
  const high = +pend.light_high;
  const B = (q) => RANGE_START + 8 + q * (c.W - RANGE_START - 16);
  rangeBar = { B, bottom, band, width: c.W - RANGE_START - 16 };
  for (let i = 0; i <= 400; i++) {
    const p = i / 400;
    c.ctx.fillStyle = grayOf(p ** 3);
    c.ctx.fillRect(c.X(p), 0, c.X(1 / 400) - c.X(0) + 1, band);
    c.ctx.fillRect(B(p), bottom, B(1 / 400) - B(0) + 1, band);
  }
  c.ctx.fillStyle = cssVar("--card");
  c.ctx.fillRect(0, bottom, B(0) - 8, band);
  c.ctx.fillStyle = "rgb(0, 0, 0)";
  c.ctx.beginPath();
  c.ctx.roundRect(6, bottom, 10, band, 2);
  c.ctx.fill();
  stripes(c.ctx, B(0) - 8, bottom, B(low), bottom + band);
  stripes(c.ctx, B(high), bottom, B(1) + 2, bottom + band);
  c.ctx.strokeStyle = cssVar("--accent");
  c.ctx.lineWidth = 1.5;
  c.ctx.setLineDash([3, 3]);
  c.ctx.beginPath();
  c.ctx.moveTo(c.X(0), band);
  c.ctx.lineTo(11, bottom);
  c.ctx.stroke();
  c.ctx.setLineDash([]);
  for (let i = 0; i <= 10; i++) {
    // i = 0: the picture's dimmest light just above black, which lands on Dimmest
    const p = i / 10;
    const q = low + (high - low) * p;
    c.ctx.beginPath();
    c.ctx.moveTo(c.X(p), 0);
    c.ctx.lineTo(c.X(p), band);
    c.ctx.lineTo(B(q), bottom);
    c.ctx.lineTo(B(q), bottom + band);
    c.ctx.stroke();
  }
}
// Brighten and Darken ramp time: the lamps over half a second after a cut, rising and falling, each halving the rest
// of the way every so many lamp steps in brightness as seen (player.Follower). Up the graph is the light range's
// lamps' bar standing up, so the curves run between Dimmest and Brightest. A dot marks each halfway point; dragging
// it sets the ramp time.
const RAMP_END = 0.5;
const LAMP_STEP = 0.04; // player.LAMP_STEP: the bridge passes the lamps a new color every 40 ms
let rampDots = null;
function drawRamps() {
  const c = canvasFor("c_ramps");
  if (!c) return;
  const left = 34;
  const right = c.W - 8;
  const top = 6;
  const base = c.H - 18;
  const T = (t) => left + (t / RAMP_END) * (right - left);
  const Y = (l) => base - l * (base - top);
  const low = +pend.light_low;
  const high = +pend.light_high;
  const L = (l) => low + (high - low) * l;
  const ctx = c.ctx;
  ctx.font = "10px Inter, system-ui, sans-serif";
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  for (let t = 0.04; t < RAMP_END; t += 0.04) {
    ctx.beginPath();
    ctx.moveTo(T(t), top);
    ctx.lineTo(T(t), base);
    ctx.stroke();
  }
  ctx.strokeStyle = cssVar("--hairline");
  for (let q = 0; q <= 4; q++) {
    ctx.beginPath();
    ctx.moveTo(left, Y(q / 4));
    ctx.lineTo(right, Y(q / 4));
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(8, (top + base) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = cssVar("--ink-faint");
  ctx.textAlign = "center";
  ctx.fillText("Lamp brightness", 0, 0);
  ctx.restore();
  for (let i = 0; i < 100; i++) {
    ctx.fillStyle = grayOf(((i + 0.5) / 100) ** 3);
    ctx.fillRect(left - 16, Y((i + 1) / 100), 10, Y(i / 100) - Y((i + 1) / 100) + 0.5);
  }
  stripes(ctx, left - 16, Y(low), left - 6, Y(0));
  stripes(ctx, left - 16, Y(1), left - 6, Y(high));
  ctx.fillStyle = "rgb(0, 0, 0)";
  ctx.beginPath();
  ctx.roundRect(left - 16, base + 4, 10, 8, 2);
  ctx.fill();
  ctx.fillStyle = cssVar("--ink-faint");
  for (let i = 0; i <= 5; i++) {
    ctx.textAlign = i === 5 ? "right" : i === 0 ? "left" : "center";
    ctx.fillText(i === 5 ? "0.5 s" : i === 0 ? "0" : (i / 10).toFixed(1), T(i / 10), c.H - 4);
  }
  const brighten = +pend.brighten;
  const darken = +pend.darken;
  const rise = (t) => (brighten ? 1 - 0.5 ** (t / (brighten * LAMP_STEP)) : 1);
  const fall = (t) => (darken ? 0.5 ** (t / (darken * LAMP_STEP)) : 0);
  const line = (f, color, width, dash) => {
    ctx.setLineDash(dash || []);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    for (let i = 0; i <= 300; i++) {
      const t = (i / 300) * RAMP_END;
      ctx[i ? "lineTo" : "moveTo"](T(t), Y(L(f(t))));
    }
    ctx.stroke();
    ctx.setLineDash([]);
  };
  line(() => 1, cssVar("--ink-faint"), 1.5, [3, 3]);
  line(() => 0, cssVar("--ink-faint"), 1.5, [3, 3]);
  line(fall, cssVar("--ink-soft"), 2.5);
  line(rise, cssVar("--accent"), 2.5);
  const dot = (steps, f, color) => {
    const t = Math.min(steps * LAMP_STEP, RAMP_END);
    const at = [T(t), Y(L(f(t)))];
    ctx.fillStyle = color;
    ctx.strokeStyle = cssVar("--card");
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(at[0], at[1], 6, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    return at;
  };
  rampDots = {
    T,
    left,
    right,
    brighten: dot(brighten, rise, cssVar("--accent")),
    darken: dot(darken, fall, cssVar("--ink-soft")),
  };
  ctx.font = "600 11px Inter, system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillStyle = cssVar("--accent");
  ctx.fillText("Brighten", right - 4, Y(L(rise(RAMP_END))) + (rise(RAMP_END) > 0.6 ? 14 : -6));
  ctx.fillStyle = cssVar("--ink-soft");
  ctx.fillText("Darken", right - 4, Y(L(fall(RAMP_END))) - 6);
}
const drawLookRows = () => [drawColor, drawAmbient, drawRange, drawRamps].forEach((draw) => draw());
addEventListener("resize", drawLookRows);
// A softening setting in lamp steps (player.LAMP_STEP, 40 ms), with the time it makes.
const lampSteps = (v) => (v < 0.5 ? "Off" : `${Math.round(v) * 40} ms`);
// Each slider: settings key, label, min, max, step, end labels, value format, help text.
const SLIDERS = [
  [
    "Color",
    [
      [
        "intensity",
        "Color",
        0,
        2,
        0.01,
        "Muted",
        "Vivid",
        (v) => (Math.abs(v - 1) < 0.005 ? "As the picture" : `${v.toFixed(2)} × as vivid`),
        "Mutes the lamps' colors or makes them more vivid than the picture.",
        null,
        "rainbow",
      ],
      [
        "ambient_brightness",
        "Ambient brightness match",
        0,
        AMBIENT_MAX,
        0,
        "Like the picture",
        "Alike",
        ambientRatio,
        "Brings lamps beside dark parts of the picture closer to the bright ones. Changing it prepares the titles' " +
          "colors again.",
        null,
        "ambient",
      ],
    ],
  ],
  [
    "Brightness",
    [
      [
        "light_low",
        "Light range",
        0,
        1,
        0.01,
        "Dark",
        "Bright",
        lightPct,
        "How dim and how bright the lamps go. Black in the picture turns them off. Drag between the handles to move " +
          "both.",
        "light_high",
        "range",
      ],
      ["light_high", "Brightest", 0, 1, 0.01, "", "", lightPct, ""],
      [
        "brighten",
        "Brighten ramp time",
        0,
        12,
        1,
        "Exact",
        "Gradual",
        lampSteps,
        "How gradually the lamps brighten after a cut: the time to get halfway. Flashes within a shot still show at once.",
        null,
        "ramps",
      ],
      [
        "darken",
        "Darken ramp time",
        0,
        12,
        1,
        "Exact",
        "Gradual",
        lampSteps,
        "How gradually the lamps dim, at a cut or within a shot: the time to get halfway. 40 or 80 ms soften the edge without showing it late.",
      ],
    ],
  ],
];
// The light range's ends keep LIGHT_GAP apart (web/settings.py), so the lamps always have a range to move in.
export const LIGHT_GAP = 0.05;
// Switches still being decided: each becomes part of the look, a setting, or goes (docs/design/interface.md).
// "inverted": the box is ticked when the setting is off.
const SWITCHES = [
  [
    "changing_light",
    "Leave out color-changing lights",
    "Police lights or a flickering sign don't change the lamps; each shows its steady color.",
    true,
  ],
  [
    "hold_color",
    "Hold each shot's color",
    "Within a shot, something that comes into view doesn't take over a lamp's color.",
    false,
  ],
  [
    "settle_balance",
    "Settle the balance between lamps",
    "The split of light between the lamps changes over about a second; overall brightness still follows every flash.",
    false,
  ],
  [
    "seeable_vote",
    "Colors too dark to see don't lead",
    "Parts too dark for their color to be seen still count for brightness, not for color.",
    false,
  ],
];
function renderSwitches() {
  $("decided").innerHTML =
    `<div class="sectitle">Being decided</div><p class="help">Changing one prepares every title's lamp colors again.</p>` +
    SWITCHES.map(
      ([key, name, help, inverted]) =>
        `<label class="decide"><input type="checkbox" data-key="${key}"${pend[key] !== inverted ? " checked" : ""}>` +
        `<b>${esc(name)}</b><small>${esc(help)}</small></label>`,
    ).join("");
  $("decided")
    .querySelectorAll("input")
    .forEach((box) => {
      const inverted = SWITCHES.find(([key]) => key === box.dataset.key)[3];
      box.onchange = () => {
        pend[box.dataset.key] = inverted ? !box.checked : box.checked;
        dirty();
      };
    });
}
const floored = (key, value) =>
  key === "light_low"
    ? Math.min(value, (pend.light_high ?? 1) - LIGHT_GAP)
    : key === "light_high"
      ? Math.max(value, (pend.light_low ?? 0) + LIGHT_GAP)
      : value;
export let pend = {}; // the sliders' values, applied or not
export let saved = {}; // the settings as the server has them
const infoBtn = (id, name) =>
  `<button class="info" type="button" aria-label="About ${esc(name)}" aria-expanded="false" ` +
  `aria-controls="tip_${id}">i</button>`;
const infoTip = (id, text) => `<div class="tipbox" id="tip_${id}" hidden>${esc(text)}</div>`;
// Info buttons: tap to open the tip, tap again to close it.
document.addEventListener("click", (e) => {
  const button = e.target.closest(".info");
  if (!button) return;
  e.preventDefault();
  const tip = $(button.getAttribute("aria-controls"));
  const opening = tip.hidden;
  tip.hidden = !opening;
  button.setAttribute("aria-expanded", opening);
});
function sliderHTML([key, name, min, max, step, lowLabel, highLabel, format, help, pair, kind]) {
  if (key === "light_high") return "";
  const top =
    `<div class="top"><span class="name"><label for="s_${key}">${name}</label>${help ? infoBtn(key, name) : ""}` +
    `</span><button class="rst" id="r_${key}" title="Reset to default${pair ? "s" : ` (${format(DEF[key])})`}" hidden>` +
    `${icon("undo")}</button><output id="v_${key}"></output>` +
    (pair ? `<output id="v_${pair}" hidden></output><button class="rst" id="r_${pair}" hidden></button>` : "") +
    `</div>${help ? infoTip(key, help) : ""}`;
  const ends = `<div class="ends"><span>${lowLabel}</span><span></span><span>${highLabel}</span></div>`;
  if (kind === "rainbow")
    return (
      `<div class="sl">${top}<div class="pic" style="--h: 16px"><canvas id="c_${key}" aria-hidden="true"></canvas>` +
      `<input type="range" id="s_${key}" min="${min}" max="${max}" step="${step}"></div>${ends}</div>`
    );
  if (kind === "ambient")
    // The slider's mark is the default's place on it, where the thumb lands when near.
    return (
      `<div class="sl">${top}<div class="pic" style="--h: 66px"><canvas id="c_${key}" aria-hidden="true"></canvas>` +
      `</div><div class="track" style="--tick: ${(ambientT(DEF[key]) * 100).toFixed(2)}%">` +
      `<input type="range" id="s_${key}" min="0" max="1" step="0.001"></div>${ends}</div>`
    );
  if (kind === "range")
    return (
      `<div class="sl">${top}<div class="pic"><canvas id="c_${key}" aria-hidden="true"></canvas>` +
      `<input class="ranged" type="range" id="s_${key}" min="${min}" max="${max}" step="${step}" ` +
      `aria-label="${name}: dimmest"><input class="ranged" type="range" id="s_${pair}" min="${min}" max="${max}" ` +
      `step="${step}" aria-label="${name}: brightest"></div>${ends}</div>`
    );
  if (kind === "ramps")
    return (
      `<div class="sl"><div class="pic" style="--h: 168px"><canvas id="c_ramps" class="ramps" aria-label="Ramp ` +
      `times: drag a dot to change one"></canvas></div>${top}` +
      `<div class="track"><input type="range" id="s_${key}" min="${min}" max="${max}" step="${step}"></div>` +
      `<div class="ends"><span>${lowLabel}</span><span>${format((min + max) / 2)}</span><span>${highLabel}</span></div></div>`
    );
  return (
    `<div class="sl"><div class="top"><span class="name">` +
    `<label for="s_${key}">${name}</label>${help ? infoBtn(key, name) : ""}</span>
      <button class="rst" id="r_${key}" title="Reset to default (${format(DEF[key])})" hidden>` +
    `${icon("undo")}</button><output id="v_${key}"></output></div>${help ? infoTip(key, help) : ""}
    <div class="track"><input type="range" id="s_${key}" min="${min}" max="${max}" step="${step}" ` +
    `value="${pend[key]}"></div>
    <div class="ends"><span>${lowLabel}</span><span>${format((min + max) / 2)}</span>` +
    `<span>${highLabel}</span></div></div>`
  );
}
let DEF = {}; // the default settings
const ALLS = () => SLIDERS.flatMap((section) => section[1]);
function syncSlider(key) {
  const slider = ALLS().find((entry) => entry[0] === key);
  const input = $("s_" + key);
  if (!input) return;
  input.value = key === "ambient_brightness" ? ambientT(+pend[key]) : pend[key];
  $("v_" + key).textContent = slider[7](+pend[key]);
  $("r_" + key).hidden = Math.abs(pend[key] - DEF[key]) < 1e-9;
  if (key === "intensity") drawColor();
  if (key === "ambient_brightness") drawAmbient();
  if (key === "brighten" || key === "darken") drawRamps();
  if (key === "light_low" || key === "light_high") {
    const low = +pend.light_low,
      high = +pend.light_high;
    $("v_light_low").textContent = `${lightPct(low)} – ${lightPct(high)}`;
    $("r_light_low").hidden = Math.abs(low - DEF.light_low) < 1e-9 && Math.abs(high - DEF.light_high) < 1e-9;
    drawRange();
    drawRamps();
  }
}
// The light range's band: dragging the lamps' bar between the thumbs moves both ends, the range's width kept.
function wireRangeBand() {
  const rangeCanvas = $("c_light_low");
  let from = null;
  rangeCanvas.onpointerdown = (e) => {
    const box = rangeCanvas.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const between = x > rangeBar?.B(+pend.light_low) && x < rangeBar?.B(+pend.light_high);
    if (!rangeBar || y < rangeBar.bottom - 4 || !between) return;
    rangeCanvas.setPointerCapture(e.pointerId);
    from = { x: e.clientX, low: +pend.light_low, high: +pend.light_high };
  };
  rangeCanvas.onpointermove = (e) => {
    if (!from) return;
    const shift = Math.max(-from.low, Math.min(1 - from.high, (e.clientX - from.x) / rangeBar.width));
    pend.light_low = Math.round((from.low + shift) * 100) / 100;
    pend.light_high = Math.round((from.high + shift) * 100) / 100;
    syncSlider("light_low");
    syncSlider("light_high");
    dirty();
  };
  rangeCanvas.onpointerup = rangeCanvas.onpointercancel = () => (from = null);
}
// The ramp graph's dots: drag one along the graph to set its ramp time.
function wireRampDots() {
  const ramps = $("c_ramps");
  let dragging = null;
  const rampTo = (e) => {
    const box = ramps.getBoundingClientRect();
    const t = ((e.clientX - box.left - rampDots.left) / (rampDots.right - rampDots.left)) * RAMP_END;
    pend[dragging] = Math.max(0, Math.min(12, Math.round(t / LAMP_STEP)));
    syncSlider(dragging);
    dirty();
  };
  ramps.onpointerdown = (e) => {
    if (!rampDots) return;
    const box = ramps.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    const near = (at) => Math.hypot(at[0] - x, at[1] - y);
    dragging = near(rampDots.brighten) <= near(rampDots.darken) ? "brighten" : "darken";
    ramps.setPointerCapture(e.pointerId);
    rampTo(e);
  };
  ramps.onpointermove = (e) => dragging && rampTo(e);
  ramps.onpointerup = ramps.onpointercancel = () => (dragging = null);
}
export async function loadLook() {
  [saved, DEF] = [await api("api/v1/settings"), await api("api/v1/defaults")];
  ALLS().forEach(([key]) => (pend[key] ??= saved[key]));
  SWITCHES.forEach(([key]) => (pend[key] ??= saved[key]));
  $("sliders").innerHTML = SLIDERS.map(
    ([title, entries]) =>
      (title === "Color"
        ? `<div class="sectitle withlink">${title}<a class="btn small" href="#calibration">Calibration</a></div>`
        : `<div class="sectitle">${title}</div>`) + entries.map(sliderHTML).join(""),
  ).join("");
  ALLS().forEach(([key]) => {
    syncSlider(key);
    $("s_" + key).oninput = () => {
      const value = +$("s_" + key).value;
      if (key === "ambient_brightness")
        pend[key] = Math.abs(value - ambientT(DEF[key])) < AMBIENT_SNAP ? DEF[key] : ambientM(value);
      else pend[key] = floored(key, value);
      syncSlider(key);
      dirty();
    };
    $("r_" + key).onclick = () => {
      pend[key] = DEF[key];
      if (key === "light_low") pend.light_high = DEF.light_high;
      syncSlider(key);
      syncSlider("light_high");
      dirty();
    };
  });
  wireRangeBand();
  wireRampDots();
  renderSwitches();
  drawLookRows();
  dirty();
}
export const lookUnsaved = () => Object.keys(pend).some((key) => Math.abs(pend[key] - saved[key]) > 1e-9);
// Leaving without applying: the sliders go back to the settings as saved.
export function lookDiscard() {
  for (const key of Object.keys(pend)) pend[key] = saved[key];
}
function dirty() {
  const changed = Object.keys(pend).some((key) => Math.abs(pend[key] - saved[key]) > 1e-9);
  $("applied").textContent = changed ? "Unsaved changes" : "";
  $("apply").disabled = !changed;
  return changed;
}
async function applyAll() {
  saved = await api("api/v1/settings", { method: "PUT", body: pend });
  dirty();
}
$("apply").onclick = applyAll;
$("resetall").onclick = () => {
  ALLS().forEach(([k]) => {
    pend[k] = DEF[k];
    syncSlider(k);
  });
  SWITCHES.forEach(([k]) => (pend[k] = DEF[k]));
  renderSwitches();
  dirty();
};
