// The Calibration page, under Rooms. The calibration as it is, on a CIE 1976 u'v' chart: each color checked as the
// color asked for (ring) and what the lamps show (dot), from the bulb table (bulb_errors), and how bright each looks
// (seen_brightness); its facts, and a wizard that measures it all again: timing with the phone, white, then each color
// and its brightness on the lamps.
import { $, api, cssVar, esc, icon, offsetText } from "./shared.js";
import { tab } from "./app.js";
import { saved } from "./look.js";
import { calState, startPhoneTiming } from "./timing.js";
import {
  D65,
  EDGE,
  LOCUS,
  M,
  SRGB,
  enc,
  fromOklab,
  hexOfLin,
  inEdge,
  lch,
  linOfUv,
  mul,
  planck,
  toOklab,
  uvHex,
  uvOfLin,
  xyToUv,
} from "./colorspace.js";

// The colors checked, at three brightnesses (Oklab).
const PATCHES = [
  { m: 1, name: "purple", level: "dim", rgb: [41, 21, 65], lab: [0.2493, 0.0426, -0.0688] },
  { m: 2, name: "purple", level: "mid", rgb: [101, 60, 150], lab: [0.4502, 0.0758, -0.1215] },
  { m: 3, name: "purple", level: "bright", rgb: [181, 124, 254], lab: [0.6994, 0.1, -0.16] },
  { m: 4, name: "violet", level: "dim", rgb: [24, 28, 71], lab: [0.2508, 0.0071, -0.0792] },
  { m: 5, name: "violet", level: "mid", rgb: [65, 73, 163], lab: [0.45, 0.013, -0.143] },
  { m: 6, name: "violet", level: "bright", rgb: [131, 148, 254], lab: [0.7003, 0.013, -0.1552] },
  { m: 7, name: "blue", level: "dim", rgb: [1, 33, 71], lab: [0.2509, -0.0208, -0.0777] },
  { m: 8, name: "blue", level: "mid", rgb: [6, 84, 162], lab: [0.4506, -0.0377, -0.138] },
  { m: 9, name: "blue", level: "bright", rgb: [83, 160, 255], lab: [0.7005, -0.0414, -0.1541] },
  { m: 10, name: "pale blue", level: "dim", rgb: [28, 34, 43], lab: [0.2501, -0.0039, -0.0189] },
  { m: 11, name: "pale blue", level: "mid", rgb: [74, 86, 106], lab: [0.4507, -0.0059, -0.0358] },
  { m: 12, name: "pale blue", level: "bright", rgb: [138, 160, 194], lab: [0.7008, -0.0107, -0.0549] },
  { m: 13, name: "lavender", level: "dim", rgb: [35, 32, 42], lab: [0.2513, 0.0092, -0.0168] },
  { m: 14, name: "lavender", level: "mid", rgb: [88, 81, 103], lab: [0.4501, 0.0179, -0.0317] },
  { m: 15, name: "lavender", level: "bright", rgb: [163, 151, 189], lab: [0.6997, 0.0276, -0.0491] },
  { m: 16, name: "magenta", level: "dim", rgb: [58, 13, 42], lab: [0.2489, 0.0771, -0.0209] },
  { m: 17, name: "magenta", level: "mid", rgb: [137, 43, 103], lab: [0.4503, 0.1389, -0.0368] },
  { m: 18, name: "magenta", level: "bright", rgb: [248, 85, 190], lab: [0.7002, 0.2159, -0.0585] },
  { m: 19, name: "red", level: "dim", rgb: [64, 12, 12], lab: [0.2495, 0.0726, 0.0341] },
  { m: 20, name: "red", level: "mid", rgb: [149, 41, 41], lab: [0.4506, 0.1303, 0.0609] },
  { m: 21, name: "red", level: "bright", rgb: [255, 100, 95], lab: [0.7008, 0.1722, 0.0807] },
  { m: 22, name: "orange", level: "dim", rgb: [55, 24, 0], lab: [0.2497, 0.0346, 0.0507] },
  { m: 23, name: "orange", level: "mid", rgb: [130, 65, 1], lab: [0.4492, 0.0631, 0.0907] },
  { m: 24, name: "orange", level: "bright", rgb: [237, 123, 4], lab: [0.6995, 0.0994, 0.1411] },
  { m: 25, name: "green", level: "dim", rgb: [7, 42, 0], lab: [0.2499, -0.0611, 0.0517] },
  { m: 26, name: "green", level: "mid", rgb: [28, 103, 1], lab: [0.4502, -0.1106, 0.0928] },
  { m: 27, name: "green", level: "bright", rgb: [59, 189, 5], lab: [0.6997, -0.1717, 0.1439] },
  { m: 28, name: "gray", level: "dim", rgb: [34, 34, 34], lab: [0.252, 0.0, 0.0] },
  { m: 29, name: "gray", level: "mid", rgb: [85, 85, 85], lab: [0.4495, 0.0, 0.0] },
  { m: 30, name: "gray", level: "bright", rgb: [158, 158, 158], lab: [0.6993, 0.0, 0.0] },
  { m: 31, name: "teal", level: "dim", rgb: [0, 41, 32], lab: [0.2506, -0.0474, 0.0049] },
  { m: 32, name: "teal", level: "mid", rgb: [1, 100, 83], lab: [0.4496, -0.0838, 0.0064] },
  { m: 33, name: "teal", level: "bright", rgb: [4, 184, 154], lab: [0.6991, -0.1305, 0.0106] },
  { m: 34, name: "cyan", level: "dim", rgb: [0, 39, 45], lab: [0.2499, -0.0374, -0.0217] },
  { m: 35, name: "cyan", level: "mid", rgb: [1, 97, 109], lab: [0.4512, -0.0676, -0.0382] },
  { m: 36, name: "cyan", level: "bright", rgb: [1, 178, 200], lab: [0.6998, -0.1045, -0.061] },
  { m: 37, name: "pale red", level: "dim", rgb: [43, 30, 29], lab: [0.2506, 0.0188, 0.0083] },
  { m: 38, name: "pale red", level: "mid", rgb: [104, 78, 75], lab: [0.4504, 0.0321, 0.0157] },
  { m: 39, name: "pale red", level: "bright", rgb: [191, 145, 141], lab: [0.6992, 0.0514, 0.0232] },
  { m: 40, name: "peach", level: "dim", rgb: [41, 31, 24], lab: [0.2489, 0.0111, 0.0168] },
  { m: 41, name: "peach", level: "mid", rgb: [101, 81, 65], lab: [0.4509, 0.0181, 0.0318] },
  { m: 42, name: "peach", level: "bright", rgb: [185, 151, 124], lab: [0.7006, 0.0277, 0.0483] },
  { m: 43, name: "pale green", level: "dim", rgb: [29, 36, 27], lab: [0.2501, -0.0146, 0.0128] },
  { m: 44, name: "pale green", level: "mid", rgb: [75, 90, 71], lab: [0.4489, -0.0269, 0.0233] },
  { m: 45, name: "pale green", level: "bright", rgb: [140, 167, 134], lab: [0.6986, -0.0429, 0.036] },
  { m: 46, name: "pale cyan", level: "dim", rgb: [22, 37, 37], lab: [0.251, -0.0196, -0.0056] },
  { m: 47, name: "pale cyan", level: "mid", rgb: [61, 92, 93], lab: [0.4511, -0.0345, -0.0115] },
  { m: 48, name: "pale cyan", level: "bright", rgb: [116, 169, 172], lab: [0.6989, -0.0524, -0.0195] },
  { m: 49, name: "pale magenta", level: "dim", rgb: [41, 30, 36], lab: [0.2507, 0.0193, -0.0053] },
  { m: 50, name: "pale magenta", level: "mid", rgb: [100, 77, 90], lab: [0.4487, 0.0351, -0.0103] },
  { m: 51, name: "pale magenta", level: "bright", rgb: [185, 145, 166], lab: [0.7004, 0.0541, -0.0137] },
];
const KMIN = 3500,
  KMAX = 9500;
const KELVINS = Array.from({ length: (KMAX - KMIN) / 50 + 1 }, (_, i) => KMIN + i * 50);
const LEVELS = { dim: 0.25, mid: 0.45, bright: 0.7 };
let TOKENS = {};
const tok = (n) => (TOKENS[n] ??= cssVar(n));

// --- the calibration: the bulb table and the brightness table, as points per brightness ---
// A row [hue, lightness, chroma, hue error, lightness error, chroma error] as a point: the color asked for (sent) and
// what the lamps show (seen) in u'v', its name (the sample it was, else "Your color") and how bright it looks.
const near = (a, b) =>
  Math.abs(a[1] - b[1]) < 0.02 && Math.abs(((a[0] - b[0] + 540) % 360) - 180) < 3 && Math.abs(a[2] - b[2]) < 0.012;
function pointOf(row, brightness) {
  const [h, L, C, dh, dL, dC] = row;
  const sentLin = fromOklab(lch(L, C, h)),
    seenLin = fromOklab(lch(L + dL, C + dC, h + dh));
  const patch = PATCHES.find((p) => {
    const [pL, pa, pb] = p.lab;
    return near([((Math.atan2(pb, pa) * 180) / Math.PI + 360) % 360, pL, Math.hypot(pa, pb)], row);
  });
  const b =
    brightness.find((q) => near(q, row)) ||
    brightness
      .filter((q) => Math.abs(q[1] - L) < 0.02 && Math.abs(((q[0] - h + 540) % 360) - 180) < 15)
      .sort((p, q) => Math.abs(p[2] - C) - Math.abs(q[2] - C))[0];
  return {
    row: [...row],
    name: patch ? patch.name : "Your color",
    sent: uvOfLin(sentLin),
    seen: uvOfLin(seenLin),
    sentHex: hexOfLin(sentLin),
    Y: mul(M, sentLin)[1],
    bright: b ? b[3] : 0,
  };
}
// A point's dot moved: its row's hue and chroma errors from where the dot is, at the lightness it is seen at.
function rowOf(p) {
  const [h, L, C, , dL] = p.row,
    lin = linOfUv(p.seen),
    lab = toOklab(lin),
    k = (L + dL) / lab[0];
  const a = lab[1] * k,
    b = lab[2] * k,
    seenC = Math.hypot(a, b),
    seenH = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const dh = ((seenH - h + 540) % 360) - 180;
  return [h, L, C, Math.round(dh * 10) / 10, dL, Math.round((seenC - C) * 1e4) / 1e4];
}
const levelOf = (row) =>
  Object.entries(LEVELS).reduce(
    (best, [name, L]) => (Math.abs(row[1] - L) < Math.abs(row[1] - LEVELS[best]) ? name : best),
    "mid",
  );

// --- state ---
const S = {
  loaded: false,
  wizard: false,
  step: "setup",
  mode: "quick",
  at: 0,
  level: "mid",
  sel: null,
  errors: [],
  brightness: [],
  white: 6500,
  offset: 0,
  settings: null,
  range: null,
  clip: null,
  devices: [],
  points: [],
  samples: [],
  whiteOn: false,
};
const STEPS = ["setup", "timing", "white", "colors", "review"];
const shows = () => (S.wizard ? S.step : "rest");
let undoStack = [],
  savedTables = null;
const snapshot = () => ({ errors: S.errors.map((r) => [...r]), brightness: S.brightness.map((r) => [...r]) });
function restore(state) {
  S.errors = state.errors.map((r) => [...r]);
  S.brightness = state.brightness.map((r) => [...r]);
  const was = S.sel;
  buildPoints();
  S.sel = was ? S.points.find((p) => near(p.row, was.row)) || null : null;
}
// The points of the brightness shown: from the tables at rest and in the review, the samples in the wizard's step.
// Grays have no hue to move, so they stay in the table without a point.
const colored = (row) => row[2] >= 0.005;
function buildPoints() {
  S.points = S.errors
    .filter((row) => colored(row) && levelOf(row) === S.level)
    .map((row) => pointOf(row, S.brightness))
    .sort((a, b) => a.row[0] - b.row[0]);
}
// Red to start with, else the first.
const firstPoint = () => S.points.find((p) => p.name === "red") || S.points[0] || null;
// A point's changes into the tables (its row in the bulb table, its brightness in the brightness table).
function writePoint(p) {
  const row = rowOf(p);
  p.row = row;
  const i = S.errors.findIndex((r) => near(r, row));
  if (i >= 0) S.errors[i] = row;
  else S.errors.push(row);
  const b = [row[0], row[1], row[2], Math.round(p.bright * 1000) / 1000];
  const j = S.brightness.findIndex((r) => near(r, row));
  if (j >= 0) S.brightness[j] = b;
  else S.brightness.push(b);
}

// --- the chart ---
const cv = $("cbchart");
let view = null,
  fill = null;
function makeView(W, H, k) {
  const pad = { l: 38, r: 16, t: 26, b: 30 },
    U0 = -0.05;
  return {
    r: devicePixelRatio || 1,
    W,
    H,
    k,
    pad,
    X: (u) => pad.l + (u - U0) * k,
    Y: (v) => H - pad.b - v * k,
    U: (x) => U0 + (x - pad.l) / k,
    V: (y) => (H - pad.b - y) / k,
  };
}
// The horseshoe as large as the space beside the panel allows; the chart no taller than it needs.
function layout() {
  TOKENS = {};
  const box = cv.parentElement;
  box.style.height = "";
  const W = cv.clientWidth;
  let H = cv.clientHeight;
  if (!W) return;
  const beside = getComputedStyle($("cbside")).position === "absolute" ? $("cbside").offsetWidth + 28 : 0;
  const k = Math.min((H - 56) / 0.6, (W - 54 - beside) / 0.69);
  if (beside && k * 0.6 + 56 < H - 1) {
    box.style.height = `${Math.ceil(k * 0.6 + 56)}px`;
    H = cv.clientHeight;
  }
  view = makeView(W, H, k);
  cv.width = Math.round(W * view.r);
  cv.height = Math.round(H * view.r);
  fill = paintLocus();
}
// The horseshoe, each point its color at full strength, darkened to sit in the page; painted a little past its edge
// and cut along the curve when drawn.
function paintLocus() {
  const w = Math.ceil(view.W),
    h = Math.ceil(view.H),
    off = new OffscreenCanvas(w, h),
    c = off.getContext("2d");
  const img = c.createImageData(w, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const u = view.U(i),
        v = view.V(j);
      if (u < -0.02 || u > 0.64 || v < 0 || v > 0.6) continue;
      const lin = linOfUv([u, v]).map((x) => Math.max(0, x)),
        top = Math.max(...lin);
      if (!(top > 0)) continue;
      const o = (j * w + i) * 4;
      for (let n = 0; n < 3; n++) img.data[o + n] = enc(lin[n] / top) * 255 * 0.62;
      img.data[o + 3] = 255;
    }
  c.putImageData(img, 0, 0);
  return off;
}
const poly = (c, pts, close = true) => {
  c.beginPath();
  pts.forEach(([u, v], i) => (i ? c.lineTo(view.X(u), view.Y(v)) : c.moveTo(view.X(u), view.Y(v))));
  if (close) c.closePath();
};
function draw() {
  if (!view) return;
  const c = cv.getContext("2d"),
    { r, W, H } = view,
    mode = shows();
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, W, H);
  c.font = "11px Inter, system-ui, sans-serif";
  c.fillStyle = tok("--ink-faint");
  c.lineWidth = 1;
  for (let t = 0; t <= 0.6001; t += 0.1) {
    c.textAlign = "center";
    c.fillText(t.toFixed(1), view.X(t), H - 10);
    c.textAlign = "right";
    c.fillText(t.toFixed(1), view.pad.l - 6, view.Y(t) + 4);
  }
  c.strokeStyle = tok("--hairline");
  c.beginPath();
  c.moveTo(view.pad.l, view.pad.t);
  c.lineTo(view.pad.l, H - view.pad.b);
  c.lineTo(view.X(0.64), H - view.pad.b);
  c.stroke();
  c.textAlign = "left";
  c.fillText("u′", view.X(0.64) + 6, H - 10);
  c.textAlign = "right";
  c.fillText("v′", view.pad.l - 6, 14);
  c.save();
  poly(c, EDGE);
  c.clip();
  c.drawImage(fill, 0, 0, W, H);
  c.restore();
  c.strokeStyle = tok("--hairline-strong");
  poly(c, EDGE);
  c.stroke();
  c.fillStyle = tok("--ink-faint");
  c.textAlign = "center";
  for (const [nm, x, y] of LOCUS)
    if ([460, 480, 500, 520, 540, 560, 580, 600, 620].includes(nm)) {
      const [u, v] = xyToUv([x, y]),
        dx = u - D65[0],
        dy = v - D65[1],
        n = Math.hypot(dx, dy);
      c.fillText(nm, view.X(u + (dx / n) * 0.028), view.Y(v + (dy / n) * 0.028) + 4);
    }
  // the film's range, and the lamps' as calibrated
  c.globalAlpha = mode === "white" ? 0.35 : 1;
  c.setLineDash([5, 4]);
  c.lineWidth = 1.5;
  c.strokeStyle = tok("--ink");
  poly(c, SRGB.map(xyToUv));
  c.stroke();
  c.setLineDash([]);
  if (S.range) {
    c.lineWidth = 2.5;
    c.strokeStyle = tok("--accent");
    poly(c, S.range[S.level]);
    c.stroke();
  }
  // white: the line it moves along, neutral, and the lamps' white
  c.globalAlpha = mode === "white" ? 1 : 0.5;
  c.strokeStyle = tok("--ink-soft");
  c.lineWidth = mode === "white" ? 2 : 1;
  poly(c, KELVINS.map(planck), false);
  c.stroke();
  if (mode === "white") {
    c.fillStyle = tok("--ink-muted");
    c.textAlign = "center";
    const end = (K, K2, text) => {
      const [u, v] = planck(K),
        [u2, v2] = planck(K2),
        n = Math.hypot(u - u2, v - v2);
      c.fillText(text, view.X(u + ((u - u2) / n) * 0.022), view.Y(v + ((v - v2) / n) * 0.022) + 4);
    };
    end(KMIN, KMIN + 500, "warmer");
    end(KMAX, KMAX - 500, "cooler");
  }
  const [nu, nv] = planck(6500);
  c.strokeStyle = tok("--ink");
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(view.X(nu) - 6, view.Y(nv));
  c.lineTo(view.X(nu) + 6, view.Y(nv));
  c.moveTo(view.X(nu), view.Y(nv) - 6);
  c.lineTo(view.X(nu), view.Y(nv) + 6);
  c.stroke();
  const [lu, lv] = planck(S.white);
  c.fillStyle = uvHex([lu, lv], 0.9);
  c.beginPath();
  c.arc(view.X(lu), view.Y(lv), mode === "white" ? 9 : 6, 0, 7);
  c.fill();
  c.strokeStyle = mode === "white" ? tok("--accent") : tok("--ink");
  c.lineWidth = 2;
  c.stroke();
  c.globalAlpha = 1;
  // the points: one at a time in the wizard's step; at rest and in the review all, or the one selected alone
  const shown =
    mode === "colors" ? [S.samples[S.at]] : mode === "review" || mode === "rest" ? (S.sel ? [S.sel] : S.points) : [];
  for (const p of shown) {
    if (!p) continue;
    const cur = mode === "colors" || p === S.sel;
    const [sx, sy, dx, dy] = [view.X(p.sent[0]), view.Y(p.sent[1]), view.X(p.seen[0]), view.Y(p.seen[1])];
    c.strokeStyle = tok("--ink-muted");
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(sx, sy);
    c.lineTo(dx, dy);
    c.stroke();
    c.strokeStyle = tok("--ink");
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(sx, sy, 4, 0, 7);
    c.stroke();
    if (cur) {
      c.strokeStyle = tok("--accent");
      c.lineWidth = 2.5;
      c.beginPath();
      c.arc(dx, dy, 15, 0, 7);
      c.stroke();
    }
    c.fillStyle = p.sentHex;
    c.strokeStyle = tok("--ink");
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(dx, dy, 6 + 2.2 * (Math.max(-1.5, Math.min(1, p.bright)) + 1), 0, 7);
    c.fill();
    c.stroke();
  }
}
// Redrawing while something is dragged: once per screen frame.
let frameAsked = false;
const redraw = () => {
  if (frameAsked) return;
  frameAsked = true;
  requestAnimationFrame(() => {
    frameAsked = false;
    draw();
    drawLoupe();
    drawBright();
    renderSwatches();
  });
};
const current = () => (shows() === "colors" ? S.samples[S.at] : S.sel);
const nearestK = (uv) =>
  KELVINS.reduce((b, k) =>
    Math.hypot(...planck(k).map((v, i) => v - uv[i])) < Math.hypot(...planck(b).map((v, i) => v - uv[i])) ? k : b,
  );
let drag = null;
const at = (e) => {
  const b = cv.getBoundingClientRect();
  return [e.clientX - b.left, e.clientY - b.top];
};
cv.addEventListener("pointerdown", (e) => {
  if (!view) return;
  const [x, y] = at(e),
    mode = shows(),
    close = (u, v) => Math.hypot(view.X(u) - x, view.Y(v) - y) < 18;
  const before = mode === "rest" ? snapshot() : null;
  if (mode === "white") {
    const [u, v] = planck(S.white);
    if (close(u, v)) drag = { white: true };
  } else if (mode === "colors") {
    const p = S.samples[S.at];
    if (close(...p.seen)) {
      drag = { p };
      showSample("color");
    }
  } else if (mode === "review" || mode === "rest") {
    const p = S.sel ? (close(...S.sel.seen) ? S.sel : null) : S.points.find((q) => close(...q.seen));
    if (p) {
      drag = { p };
      S.sel = p;
    } else if (S.sel) S.sel = null;
    else if (mode === "rest" && inEdge([view.U(x), view.V(y)])) {
      // a color of your own, at this brightness: asked for and shown at the same place to start
      const lab = toOklab(linOfUv([view.U(x), view.V(y)])),
        k = LEVELS[S.level] / lab[0];
      const row = [
        Math.round((((Math.atan2(lab[2], lab[1]) * 180) / Math.PI + 360) % 360) * 10) / 10,
        LEVELS[S.level],
        Math.round(Math.hypot(lab[1], lab[2]) * k * 1e4) / 1e4,
        0,
        0,
        0,
      ];
      S.errors.push(row);
      buildPoints();
      S.sel = S.points.find((q) => near(q.row, row));
      drag = { p: S.sel, added: true };
    }
    renderSide();
  }
  if (drag) {
    drag.before = before;
    cv.setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  draw();
  drawLoupe();
  drawBright();
});
cv.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const [x, y] = at(e),
    uv = [view.U(x), view.V(y)];
  if (drag.white) setWhite(nearestK(uv));
  else if (inEdge(uv)) {
    drag.p.seen = uv;
    drag.moved = true;
  }
  redraw();
});
const endDrag = () => {
  if (drag?.p && (drag.moved || drag.added) && shows() === "rest") {
    writePoint(drag.p);
    change(drag.before);
  }
  drag = null;
};
cv.addEventListener("pointerup", endDrag);
cv.addEventListener("pointercancel", endDrag);
// Arrow keys nudge the selected dot.
let nudgeBefore = null;
addEventListener("keydown", (e) => {
  if (tab !== "calibration") return;
  const p = current(),
    d = { ArrowLeft: [-0.001, 0], ArrowRight: [0.001, 0], ArrowUp: [0, 0.001], ArrowDown: [0, -0.001] }[e.key];
  if (
    !p ||
    !d ||
    $("cbboard").hidden ||
    /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName) ||
    e.target.getAttribute("role") === "slider"
  )
    return;
  const uv = [p.seen[0] + d[0], p.seen[1] + d[1]];
  if (!inEdge(uv)) return;
  e.preventDefault();
  if (shows() === "rest" && !nudgeBefore) nudgeBefore = snapshot();
  p.seen = uv;
  redraw();
});
addEventListener("keyup", (e) => {
  if (nudgeBefore && e.key.startsWith("Arrow")) {
    writePoint(current());
    change(nudgeBefore);
    nudgeBefore = null;
  }
});

// --- changes at rest: pending until applied, undone one by one ---
function change(before) {
  undoStack.push(before);
  renderPending();
}
function renderPending() {
  const n = undoStack.length;
  $("cbpending").hidden = !n || S.wizard;
  $("cbpendingcount").textContent = `${n} unsaved ${n === 1 ? "change" : "changes"}`;
}
const undo = () => {
  if (undoStack.length) {
    restore(undoStack.pop());
    renderAll();
  }
};
$("cbundo").onclick = undo;
$("cbcancel").onclick = () => {
  restore(savedTables);
  undoStack = [];
  renderAll();
};
$("cbapply").onclick = async () => {
  await saveTables();
  undoStack = [];
  renderAll();
};
addEventListener("keydown", (e) => {
  if (
    tab === "calibration" &&
    (e.ctrlKey || e.metaKey) &&
    !e.shiftKey &&
    e.key.toLowerCase() === "z" &&
    shows() === "rest" &&
    undoStack.length &&
    !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)
  ) {
    e.preventDefault();
    undo();
  }
});
async function saveTables() {
  const saved = await api("api/v1/settings", {
    method: "PUT",
    body: { bulb_errors: S.errors, seen_brightness: S.brightness },
  });
  S.errors = saved.bulb_errors;
  S.brightness = saved.seen_brightness;
  savedTables = snapshot();
  S.range = await api("api/v1/calibration/range").catch(() => S.range);
}

// --- the close-up and the brightness chart ---
let loupeView = null,
  loupeDrag = null;
function drawLoupe() {
  const lc = $("cbloupe"),
    white = shows() === "white";
  const p = white ? { seen: planck(S.white), sent: D65 } : current();
  if (!lc || !p || !lc.clientWidth || !fill) return;
  const r = devicePixelRatio || 1,
    W = lc.clientWidth,
    H = lc.clientHeight;
  if (lc.width !== Math.round(W * r) || lc.height !== Math.round(H * r)) {
    lc.width = Math.round(W * r);
    lc.height = Math.round(H * r);
  }
  if (!loupeDrag) {
    // white: the whole line, with a little room round it; a color: centered on its dot
    let cu = p.seen[0],
      cv0 = p.seen[1],
      k = Math.min(W, H) / 0.06;
    if (white) {
      const line = KELVINS.map(planck),
        us = line.map((q) => q[0]),
        vs = line.map((q) => q[1]);
      const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
      cu = (u0 + u1) / 2;
      cv0 = (v0 + v1) / 2;
      k = Math.min((W - 56) / (u1 - u0), (H - 56) / (v1 - v0));
    }
    loupeView = {
      k,
      cu,
      cv: cv0,
      X: (u) => W / 2 + (u - cu) * k,
      Y: (v) => H / 2 - (v - cv0) * k,
      U: (x) => cu + (x - W / 2) / k,
      V: (y) => cv0 - (y - H / 2) / k,
    };
  }
  const c = lc.getContext("2d"),
    L = loupeView,
    s = L.k / view.k;
  c.setTransform(r, 0, 0, r, 0, 0);
  c.fillStyle = tok("--deep");
  c.fillRect(0, 0, W, H);
  c.save();
  c.beginPath();
  EDGE.forEach(([u, v], i) => (i ? c.lineTo(L.X(u), L.Y(v)) : c.moveTo(L.X(u), L.Y(v))));
  c.closePath();
  c.clip();
  c.setTransform(r * s, 0, 0, r * s, r * (W / 2 - view.X(L.cu) * s), r * (H / 2 - view.Y(L.cv) * s));
  c.drawImage(fill, 0, 0, view.W, view.H);
  c.restore();
  c.setTransform(r, 0, 0, r, 0, 0);
  if (white) {
    c.strokeStyle = tok("--ink-soft");
    c.lineWidth = 2;
    c.beginPath();
    KELVINS.forEach((K, i) => {
      const [u, v] = planck(K);
      i ? c.lineTo(L.X(u), L.Y(v)) : c.moveTo(L.X(u), L.Y(v));
    });
    c.stroke();
    const [nu, nv] = planck(6500),
      [wu, wv] = planck(S.white);
    c.fillStyle = uvHex([wu, wv], 0.9);
    c.beginPath();
    c.arc(L.X(wu), L.Y(wv), 10, 0, 7);
    c.fill();
    c.strokeStyle = tok("--accent");
    c.lineWidth = 2.5;
    c.stroke();
    for (const [color, width] of [
      [tok("--deep"), 4],
      [tok("--ink"), 1.5],
    ]) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(L.X(nu) - 7, L.Y(nv));
      c.lineTo(L.X(nu) + 7, L.Y(nv));
      c.moveTo(L.X(nu), L.Y(nv) - 7);
      c.lineTo(L.X(nu), L.Y(nv) + 7);
      c.stroke();
    }
    c.fillStyle = tok("--ink-muted");
    c.font = "11px Inter, system-ui, sans-serif";
    c.textAlign = "center";
    const end = (K, K2, text) => {
      const [u, v] = planck(K),
        [u2, v2] = planck(K2),
        n = Math.hypot(u - u2, v - v2);
      c.fillText(text, L.X(u + ((u - u2) / n) * 0.004), L.Y(v + ((v - v2) / n) * 0.004) + 4);
    };
    end(KMIN, KMIN + 300, "warmer");
    end(KMAX, KMAX - 300, "cooler");
    return;
  }
  const [sx, sy, dx, dy] = [L.X(p.sent[0]), L.Y(p.sent[1]), L.X(p.seen[0]), L.Y(p.seen[1])];
  c.strokeStyle = tok("--ink-muted");
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(sx, sy);
  c.lineTo(dx, dy);
  c.stroke();
  c.strokeStyle = tok("--ink");
  c.lineWidth = 2;
  c.beginPath();
  c.arc(sx, sy, 6, 0, 7);
  c.stroke();
  c.fillStyle = p.sentHex;
  c.beginPath();
  c.arc(dx, dy, 10, 0, 7);
  c.fill();
  c.stroke();
  c.strokeStyle = tok("--accent");
  c.lineWidth = 2.5;
  c.beginPath();
  c.arc(dx, dy, 16, 0, 7);
  c.stroke();
}
function wireLoupe() {
  const lc = $("cbloupe");
  if (!lc) return;
  const pos = (e) => {
    const b = lc.getBoundingClientRect();
    return [loupeView.U(e.clientX - b.left), loupeView.V(e.clientY - b.top)];
  };
  const move = (e) => {
    if (!loupeDrag) return;
    const uv = pos(e);
    if (shows() === "white") setWhite(nearestK(uv));
    else if (inEdge(uv)) {
      current().seen = uv;
      loupeDrag.moved = true;
    }
    redraw();
  };
  lc.onpointerdown = (e) => {
    loupeDrag = { before: shows() === "rest" ? snapshot() : null, moved: false };
    lc.setPointerCapture(e.pointerId);
    if (shows() === "colors") showSample("color");
    move(e);
  };
  lc.onpointermove = move;
  lc.onpointerup = lc.onpointercancel = () => {
    if (loupeDrag?.before && loupeDrag.moved) {
      writePoint(current());
      change(loupeDrag.before);
    }
    loupeDrag = null;
    drawLoupe();
  };
}
// Perceived brightness: a bar for each color in hue order, up (brighter) or down (dimmer) from the white lamp's line.
function drawBright() {
  const bc = $("cbbars");
  if (!bc || !bc.clientWidth) return;
  const r = devicePixelRatio || 1,
    W = bc.clientWidth,
    H = bc.clientHeight;
  if (bc.width !== Math.round(W * r) || bc.height !== Math.round(H * r)) {
    bc.width = Math.round(W * r);
    bc.height = Math.round(H * r);
  }
  const c = bc.getContext("2d");
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, W, H);
  const pts = S.points,
    n = Math.max(1, pts.length),
    left = 52,
    top = 8,
    bottom = H - 8,
    mid = (top + bottom) / 2,
    half = (bottom - top) / 2;
  const slot = (W - left) / n,
    bw = Math.max(4, Math.min(22, slot - 6));
  const reach = Math.max(0.5, ...pts.map((p) => Math.abs(p.bright))) * 1.1;
  c.font = "11px Inter, system-ui, sans-serif";
  c.fillStyle = tok("--ink-faint");
  c.textAlign = "right";
  c.fillText("brighter", left - 8, top + 10);
  c.fillText("dimmer", left - 8, bottom - 2);
  c.strokeStyle = tok("--ink-muted");
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(left, Math.round(mid) + 0.5);
  c.lineTo(W, Math.round(mid) + 0.5);
  c.stroke();
  bc.slots = [];
  pts.forEach((p, i) => {
    const x = left + slot * i + (slot - bw) / 2,
      h = (p.bright / reach) * half,
      y = Math.min(mid, mid - h),
      height = Math.max(2, Math.abs(h));
    c.fillStyle = p.sentHex;
    c.fillRect(x, y, bw, height);
    if (p === S.sel) {
      c.strokeStyle = tok("--accent");
      c.lineWidth = 2;
      c.strokeRect(x - 2.5, y - 2.5, bw + 5, height + 5);
    }
    bc.slots.push([left + slot * i, left + slot * (i + 1), p]);
  });
  bc.onclick = (e) => {
    const x = e.clientX - bc.getBoundingClientRect().left,
      hit = bc.slots.find(([a, b]) => x >= a && x < b);
    if (hit) {
      S.sel = hit[2];
      renderSide();
      draw();
    }
  };
}

// --- the lamps during the wizard ---
let sampleTimer = null;
// The sample on the lamps beside white: raw while its color is judged, with its answer while its brightness is.
function showSample(how) {
  const p = S.samples[S.at];
  if (!p) return;
  clearTimeout(sampleTimer);
  sampleTimer = setTimeout(() => {
    const body = { action: "show", lab: p.lab, white: 2 ** p.bright };
    if (how === "brightness") {
      const table = S.errors.filter((r) => !near(r, p.row));
      table.push(rowOf(p));
      body.errors = table;
    }
    api("api/v1/calibration/sample", { method: "POST", body }).catch((e) => toast(e.message));
  }, 80);
}
const stopSample = () => {
  clearTimeout(sampleTimer);
  return api("api/v1/calibration/sample", { method: "POST", body: { action: "stop" } }).catch(() => {});
};
let whiteTimer = null;
function setWhite(K) {
  S.white = Math.min(KMAX, Math.max(KMIN, Math.round(K / 50) * 50));
  syncWhite();
  if (S.whiteOn) {
    clearTimeout(whiteTimer);
    whiteTimer = setTimeout(
      () =>
        api("api/v1/white", { method: "POST", body: { action: "preview", kelvin: S.white } }).catch((e) =>
          toast(e.message),
        ),
      100,
    );
  }
}
async function whiteStart() {
  if (S.whiteOn) return;
  S.whiteOn = true;
  await api("api/v1/white", { method: "POST", body: { action: "start", kelvin: S.white } }).catch((e) =>
    toast(e.message),
  );
}
async function whiteEnd(action) {
  if (!S.whiteOn) return;
  S.whiteOn = false;
  clearTimeout(whiteTimer);
  const result = await api("api/v1/white", { method: "POST", body: { action, kelvin: S.white } }).catch(() => null);
  if (result?.white_k) {
    S.white = result.white_k;
    Object.assign(saved, { white_k: result.white_k, white_gains: result.white_gains });
  }
}
const toast = (text) => {
  const m = $("cbmsg");
  if (m) m.textContent = text;
};
// What the lamps do on entering a step: the white for White, the sample for Colors and brightness, nothing else.
async function enterStep(step) {
  if (S.step === "white" && step !== "white") await whiteEnd("cancel");
  if (S.step === "colors" && step !== "colors") await stopSample();
  S.step = step;
  if (step === "white") await whiteStart();
  if (step === "colors") showSample("color");
  if (step === "review") {
    buildPoints();
    S.sel = firstPoint();
  }
}
async function leave() {
  if (S.whiteOn) await whiteEnd("cancel");
  await stopSample();
}

// --- white: the bar is the slider ---
const whiteRgb = (K) => {
  const lin = (T) => linOfUv(planck(T)),
    a = lin(K),
    b = lin(6500),
    g = a.map((v, i) => v / b[i]),
    top = Math.max(...g);
  return "rgb(" + g.map((v) => Math.round(enc(Math.max(0, v / top)) * 255)).join(",") + ")";
};
const kbarStops = () =>
  Array.from(
    { length: 13 },
    (_, i) => `${whiteRgb(KMIN + ((KMAX - KMIN) * i) / 12)} ${((i / 12) * 100).toFixed(1)}%`,
  ).join(",");
const ktext = (K) => `${K} K` + (Math.abs(K - 6500) < 60 ? " (neutral)" : K < 6500 ? " (warmer)" : " (cooler)");
function syncWhite() {
  const bar = $("cbkbar"),
    line = $("cbkline"),
    out = $("cbkout");
  if (bar && line) {
    line.style.transform = `translateX(${Math.round(((S.white - KMIN) / (KMAX - KMIN)) * (bar.clientWidth - 6))}px)`;
    bar.setAttribute("aria-valuenow", S.white);
    bar.setAttribute("aria-valuetext", ktext(S.white));
  }
  if (out) out.textContent = ktext(S.white);
}
function wireWhiteBar() {
  const bar = $("cbkbar");
  if (!bar) return;
  const atX = (e) => {
    const b = bar.getBoundingClientRect();
    setWhite(KMIN + ((e.clientX - b.left - 3) / (b.width - 6)) * (KMAX - KMIN));
    redraw();
  };
  bar.onpointerdown = (e) => {
    bar.setPointerCapture(e.pointerId);
    bar.dragging = true;
    bar.focus();
    atX(e);
  };
  bar.onpointermove = (e) => {
    if (bar.dragging) atX(e);
  };
  bar.onpointerup = bar.onpointercancel = () => (bar.dragging = false);
  bar.onkeydown = (e) => {
    const to = {
      ArrowLeft: S.white - 50,
      ArrowDown: S.white - 50,
      ArrowRight: S.white + 50,
      ArrowUp: S.white + 50,
      Home: KMIN,
      End: KMAX,
    }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setWhite(to);
    redraw();
  };
}

// --- the panel beside the chart ---
const side = $("cbside");
const offText = offsetText;
function agoText(seconds) {
  const minutes = Math.max(0, Math.floor((Date.now() / 1000 - seconds) / 60));
  const parts = [
    [Math.floor(minutes / 1440), "day"],
    [Math.floor((minutes % 1440) / 60), "hour"],
    [minutes % 60, "minute"],
  ];
  const from = parts.findIndex(([n]) => n > 0);
  return (
    (from < 0
      ? "0 minutes"
      : parts
          .slice(from)
          .map(([n, unit]) => `${n} ${unit}${n === 1 ? "" : "s"}`)
          .join(" ")) + " ago"
  );
}
// A day as today, yesterday or its date.
function dayText(seconds) {
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  const then = new Date(seconds * 1000),
    days = Math.round(day(new Date()) - day(then));
  return days === 0
    ? "today"
    : days === 1
      ? "yesterday"
      : then.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
// The player last timed with the phone: its name, its offset and when.
function measured() {
  const times = S.settings?.timing_measured || {},
    id = Object.keys(times).sort((a, b) => times[b] - times[a])[0];
  if (!id) return null;
  const device = S.devices.find((d) => d.id === id);
  return { name: device ? device.name : "a player", offset: S.settings.player_offsets[id] || 0, at: times[id] };
}
const levelTabs = () => `<div class="btns cbtabsrow"><div class="cblevels" role="group" aria-label="Brightness">
  ${Object.keys(LEVELS)
    .map(
      (l) =>
        `<button type="button" data-level="${l}" aria-pressed="${S.level === l}">${l[0].toUpperCase() + l.slice(1)}</button>`,
    )
    .join("")}</div>
  ${S.sel ? `<button class="btn small" type="button" data-showall>Show all colors</button>` : ""}</div>`;
function facts() {
  const m = measured(),
    counts = Object.keys(LEVELS).map((l) => S.errors.filter((r) => colored(r) && levelOf(r) === l).length);
  const colors = counts.every((n) => n === counts[0])
    ? `${counts[0]} checked at each brightness`
    : Object.keys(LEVELS)
        .map((l, i) => `${counts[i]} ${l}`)
        .join(" · ");
  return `<dl class="cbfacts"><dt>Timing</dt><dd>${m ? offText(m.offset) : "Not measured"}</dd><dt>White</dt><dd>${ktext(S.white)}</dd><dt>Colors</dt><dd>${colors}</dd></dl>`;
}
const swatchBox = `<div class="cbswatches" id="cbswatches"><div><span>Requested</span><i></i></div><div><span>Measured</span><i></i></div></div>`;
function renderSwatches() {
  const p = current(),
    box = $("cbswatches");
  if (!p || !box) return;
  box.children[0].lastElementChild.style.background = p.sentHex;
  box.children[1].lastElementChild.style.background = uvHex(p.seen, p.Y);
}
const brightSlider = (p) => `<div class="sl"><div class="top"><span class="name">Brightness</span></div>
  <div class="track"><input type="range" id="cbbright" min="-1.5" max="1" step="0.05" value="${p.bright}" aria-label="How bright ${esc(p.name)} looks next to the white lamp"></div>
  <div class="ends"><span>Dimmer</span><span>Brighter</span></div></div>`;
const loupeBox = (white) =>
  `<div class="cbloupe${white ? " whole" : ""}"><canvas id="cbloupe" aria-label="${white ? "Close-up of the white line; the cross is neutral" : "Close-up: drag the dot or use the arrow keys"}"></canvas></div>`;
const barsBox = `<div class="cbbars"><b>Perceived brightness</b><canvas id="cbbars" aria-label="How bright each color looks next to the white lamp"></canvas></div>`;
function renderSide() {
  const mode = shows(),
    p = S.sel;
  if (mode === "rest") {
    const done = S.settings?.calibration_done || {};
    side.innerHTML = `<h3>Calibration <small>${done.at ? `${done.mode === "full" ? "Full" : "Quick"} · ${dayText(done.at)}` : "Not calibrated"}</small></h3>
      ${facts()}${levelTabs()}
      ${p ? swatchBox + loupeBox() + brightSlider(p) : ""}
      ${barsBox}`;
  } else if (mode === "white") {
    side.innerHTML = `<h3>White <small>about 1 min</small></h3>
      <p>Show a white or light gray picture on the TV. Drag the bar until the lamps' white matches the TV.</p>
      <div class="sl"><div class="top"><span class="name">The lamps' white</span><output id="cbkout"></output></div>
        <div class="cbkbar" id="cbkbar" role="slider" tabindex="0" aria-label="The lamps' white, from warmer to cooler" aria-valuemin="${KMIN}" aria-valuemax="${KMAX}"
          style="background:linear-gradient(90deg,${kbarStops()})"><span class="neutral">Neutral</span><span class="handle" id="cbkline"></span></div>
        <div class="ends"><span>Warmer</span><span>Cooler</span></div></div>
      ${loupeBox(true)}
      <div class="help" id="cbmsg"></div>
      <div class="btns"><button class="btn" type="button" data-go="timing">Back</button><button class="btn primary" type="button" data-whitesave>Save &amp; Next</button></div>`;
  } else if (mode === "colors") {
    const q = S.samples[S.at];
    side.innerHTML = `<h3>Colors and brightness <small>${S.at + 1} of ${S.samples.length} · ${esc(q.name)}${S.mode === "full" ? `, ${q.levelName}` : ""}</small></h3>
      <div class="cbdots" role="group" aria-label="Colors">${S.samples.map((s, i) => `<button type="button" data-i="${i}" class="${s.saved ? "saved" : ""}" ${i === S.at ? 'aria-current="true"' : ""} style="background:${s.sentHex}" aria-label="${esc(s.name)}, ${s.saved ? "saved" : "not saved"}"></button>`).join("")}</div>
      ${swatchBox}${loupeBox()}${brightSlider(q)}
      <div class="help" id="cbmsg"></div>
      <div class="btns"><button class="btn" type="button" data-prev>Previous</button><button class="btn primary" type="button" data-next>Save &amp; Next</button></div>`;
  } else if (mode === "review") {
    side.innerHTML = `<h3>Review <small>${S.points.length} colors</small></h3>
      ${facts()}${levelTabs()}
      ${p ? swatchBox + loupeBox() + brightSlider(p) : ""}
      ${barsBox}
      <div class="btns"><button class="btn" type="button" data-go="colors">Back</button><button class="btn primary" type="button" data-finish>Save</button></div>`;
  }
  renderSwatches();
  const br = $("cbbright");
  if (br) {
    br.onpointerdown = br.onkeydown = () => {
      if (shows() === "rest" && !br.before) br.before = snapshot();
    };
    br.oninput = () => {
      const q = current();
      q.bright = +br.value;
      if (shows() === "colors") showSample("brightness");
      redraw();
    };
    br.onchange = () => {
      if (shows() === "rest" && br.before) {
        writePoint(current());
        change(br.before);
        br.before = null;
      }
    };
  }
  wireWhiteBar();
  wireLoupe();
  syncWhite();
  drawLoupe();
  drawBright();
}
side.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.level) {
    S.level = b.dataset.level;
    buildPoints();
    S.sel = firstPoint();
    renderAll();
  } else if (b.hasAttribute("data-showall")) {
    S.sel = null;
    renderSide();
    draw();
  }
});

// --- the wizard's steps ---
function samplesFor(mode) {
  const levels = mode === "full" ? ["dim", "mid", "bright"] : ["mid"];
  return levels
    .flatMap((level) =>
      PATCHES.filter((p) => p.level === level && p.name !== "gray").map((patch) => {
        const [L, a, b] = patch.lab,
          h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
          C = Math.hypot(a, b);
        const base = [Math.round(h * 10) / 10, L, Math.round(C * 1e4) / 1e4, 0, 0, 0];
        const row = S.errors.find((r) => near(r, base)) || base;
        return { ...pointOf(row, S.brightness), name: patch.name, lab: patch.lab, levelName: level, saved: false };
      }),
    )
    .sort((p, q) => (p.levelName === q.levelName ? p.row[0] - q.row[0] : 0));
}
async function renderClip() {
  const box = $("cbclip"),
    c = S.clip;
  const ready = c?.found && c.status === "done";
  box.innerHTML = ready
    ? `<span class="cbpill yes">${icon("check")}In your library</span><span class="help">"lighterr calibration"</span>`
    : c?.found
      ? `<span class="cbpill">Preparing ${Math.round((c.progress || 0) * 100)} %</span><span class="help">Ready in a minute or two.</span>`
      : `<span class="cbpill">Not in your library</span><a class="btn small" href="static/calibration.mp4" download="lighterr calibration.mp4">Download (91 KB)</a>
         <button class="btn small" type="button" data-recheck>Check again</button><span class="help cbwide">Add it to a library on your media server.</span>`;
}
const onPhone = () => matchMedia("(pointer: coarse)").matches && !!navigator.mediaDevices;
function renderTiming() {
  $("cbtimingpanel").innerHTML = `<h3>Timing <small>about 2 min</small></h3>
    <p>Play "lighterr calibration" on the TV and point your phone at the TV and one lamp.</p>
    <p>Hold the phone sideways.</p>
    ${
      onPhone()
        ? `<div class="btns"><button class="btn" type="button" data-go="setup">Back</button><button class="btn primary" type="button" data-phone>Start</button><button class="btn" type="button" data-go="white">Skip</button></div>`
        : `<p class="help">Open this page on your phone to time the lamps. The other steps work without it.</p>
         <div class="btns"><button class="btn" type="button" data-go="setup">Back</button><button class="btn primary" type="button" data-go="white">OK</button></div>`
    }`;
  const m = measured();
  $("cbmeasured").innerHTML = m
    ? `${offText(m.offset)} <span class="muted">· ${agoText(m.at)}</span>`
    : `<span class="muted">Not measured</span>`;
  const off = $("cboff");
  off.value = S.offset;
  $("cboffout").textContent = offText(S.offset);
  off.oninput = () => {
    S.offset = +off.value;
    $("cboffout").textContent = offText(S.offset);
  };
  off.onchange = () =>
    api("api/v1/settings", {
      method: "PUT",
      body: { manual_offset: S.offset, manual_offset_on: Math.abs(S.offset) > 0.001 },
    }).catch(() => {});
}
// One phone, sideways and upright: the same size, a check or a cross on its screen.
const phoneSvg = (sideways, good) => {
  const w = sideways ? 230 : 126,
    h = sideways ? 126 : 230,
    color = good ? "var(--ok)" : "var(--bad)";
  const mark = good ? "M-14 1l9 9 19-22" : "M-13 -13l26 26M13 -13l-26 26";
  return `<svg class="${sideways ? "" : "upright"}" viewBox="-3 -3 ${w + 6} ${h + 6}" role="img" aria-label="${sideways ? "Phone held sideways: right" : "Phone held upright: wrong"}">
    <rect x="0" y="0" width="${w}" height="${h}" rx="18" fill="var(--deep)" stroke="var(--hairline-strong)" stroke-width="2.5"/>
    <rect x="9" y="9" width="${w - 18}" height="${h - 18}" rx="11" fill="var(--surface)"/>
    <circle cx="${w / 2}" cy="${h / 2}" r="30" fill="${color}" opacity="0.18"/>
    <path transform="translate(${w / 2},${h / 2})" d="${mark}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
};
$("cbhold").innerHTML = phoneSvg(true, true) + phoneSvg(false, false);

function renderAll() {
  const mode = shows();
  $("cbstart").hidden = S.wizard;
  $("cbsteps").hidden = !S.wizard;
  $("cbsetup").hidden = mode !== "setup";
  $("cbtiming").hidden = mode !== "timing";
  $("cbboard").hidden = mode === "setup" || mode === "timing";
  renderPending();
  document.querySelectorAll("#cbsteps .cbstep").forEach((b) => {
    if (b.dataset.step === S.step) b.setAttribute("aria-current", "step");
    else b.removeAttribute("aria-current");
    b.classList.toggle("done", STEPS.indexOf(b.dataset.step) < STEPS.indexOf(S.step));
  });
  document
    .querySelectorAll("#cbsetup .cbmode")
    .forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === S.mode));
  if (mode === "setup") renderClip();
  else if (mode === "timing") renderTiming();
  else {
    renderSide();
    layout();
    draw();
    drawLoupe();
    drawBright();
    syncWhite();
  }
}
$("calibration").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b || (b.closest("#cbside") && (b.dataset.level || b.hasAttribute("data-showall")))) return;
  if (b.id === "cbgo") {
    S.wizard = true;
    S.step = "setup";
    S.at = 0;
  } else if (b.closest("#cbsteps")) await enterStep(b.dataset.step);
  else if (b.dataset.mode) S.mode = b.dataset.mode;
  else if (b.hasAttribute("data-recheck")) S.clip = await calState();
  else if (b.hasAttribute("data-cancel")) {
    await leave();
    S.wizard = false;
  } else if (b.dataset.go) {
    if (b.dataset.go === "timing" && S.step === "setup") {
      S.samples = samplesFor(S.mode);
      S.at = 0;
    }
    await enterStep(b.dataset.go);
  } else if (b.hasAttribute("data-phone")) {
    startPhoneTiming();
    return;
  } else if (b.hasAttribute("data-whitesave")) {
    await whiteEnd("save");
    await enterStep("colors");
  } else if (b.hasAttribute("data-next")) {
    const q = S.samples[S.at];
    writePoint(q);
    q.saved = true;
    try {
      await saveTables();
    } catch (err) {
      toast(err.message);
      return;
    }
    if (S.at < S.samples.length - 1) {
      S.at++;
      showSample("color");
    } else await enterStep("review");
  } else if (b.hasAttribute("data-prev")) {
    if (S.at > 0) {
      S.at--;
      showSample("color");
    } else await enterStep("white");
  } else if (b.dataset.i) {
    S.at = +b.dataset.i;
    showSample("color");
  } else if (b.hasAttribute("data-finish")) {
    await saveTables();
    S.settings = await api("api/v1/settings", {
      method: "PUT",
      body: { calibration_done: { mode: S.mode, at: Date.now() / 1000 } },
    });
    await leave();
    S.wizard = false;
    buildPoints();
    S.sel = firstPoint();
  } else return;
  renderAll();
});
addEventListener("resize", () => {
  if (tab === "calibration" && !$("cbboard").hidden) {
    layout();
    draw();
    drawLoupe();
    drawBright();
    syncWhite();
  }
});

async function load() {
  const [settings, range, clip, areas] = await Promise.all([
    api("api/v1/settings"),
    api("api/v1/calibration/range").catch(() => null),
    calState(),
    api("api/v1/areas").catch(() => ({})),
  ]);
  S.settings = settings;
  S.range = range;
  S.clip = clip;
  S.devices = areas.devices || [];
  S.white = settings.white_k;
  S.offset = settings.manual_offset_on ? settings.manual_offset : 0;
  if (!S.loaded || !undoStack.length) {
    S.errors = settings.bulb_errors.map((r) => [...r]);
    S.brightness = settings.seen_brightness.map((r) => [...r]);
    savedTables = snapshot();
    buildPoints();
    S.sel = firstPoint();
  }
  S.loaded = true;
  if (S.wizard) await enterStep(S.step);
  renderAll();
}
export { load as loadCalibration, leave as leaveCalibration };
