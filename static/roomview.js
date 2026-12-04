// The lamp editor: the TV on its wall and an open floor in 3D, the lamps placed around it, and a list of everything
// beside it. No room shape: rooms are rarely rectangles, and the look only uses each lamp's direction from the screen.
//
// Positions are kept in Hue's units, as the look reads them: x across (the TV spans -0.46 to 0.46), y from the room
// (-1) to the TV's wall (1), z from the floor (-1) up, heights drawn scaled by ZF. The TV's size turns them into
// metres: the view's world has x across, y up from the floor and z out from the TV's wall, all in metres.
import { esc, LAMPCOL } from "./shared.js";

const ZF = 0.55;
const TV_TOP = 0.42;
const WALL_Z = 0;
const ON_WALL = WALL_Z + 0.03; // where a wall lamp is drawn: on the wall, a little in front of it
const SNAP = 0.25; // a lamp brought within 25 cm of the wall goes onto it
const REACH = 12; // how far from the TV a lamp can go, in metres
const MAX_HEIGHT = 3.2;
const ACCENT = [245, 165, 36];

const tvWidth = (inches) => (inches * 0.0254 * 16) / Math.hypot(16, 9);
const metresPerUnit = (inches) => tvWidth(inches) / 0.92;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (k) => {
  k = clamp(k, 0, 1);
  return k * k * (3 - 2 * k);
};
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function roomEditor({ canvas, list, hint, onEdit, onIdentify }) {
  // The area being edited: its TV size and lamps ({channel, name, x, y, z in Hue units, wall, hue, hueWall}).
  let model = null;
  let colors = null; // the lamps' live colors (0 to 1), or null for each lamp's own key color
  let sel = null; // "tv", a lamp's index, or null
  const view = { yaw: -0.38, pitch: 0.3, dist: 5, shift: 0, drag: null, hits: [], corners: [] };
  let gridKey = null;
  const grid = document.createElement("canvas");
  let frame = 0;

  // --- units ---
  const S = () => metresPerUnit(model.inches);
  const world = (lamp) => ({
    x: lamp.x * S(),
    y: (lamp.z * ZF + ZF) * S(),
    z: lamp.wall ? ON_WALL : WALL_Z + (1 - lamp.y) * S(),
  });
  const fromWorld = (lamp, w) => {
    lamp.x = w.x / S();
    lamp.z = w.y / S() / ZF - 1;
    lamp.y = lamp.wall ? 1 : 1 - (w.z - WALL_Z) / S();
  };
  const tv = () => {
    const w = tvWidth(model.inches);
    const h = (w * 9) / 16;
    return { x: 0, y: (TV_TOP * ZF + ZF) * S() - h / 2, z: ON_WALL, w, h };
  };

  // --- camera: it looks at the TV (no higher than 0.7 m, so the camera sits low) and turns around it, a little from
  // the side and about 17 degrees down. Zooming changes its distance, from 1.5 m to 20 m in every area. ---
  const NEAREST = 1.5;
  const FARTHEST = 20;
  // It starts far enough back that the TV, every lamp and each lamp's spot on the floor are in the picture with a
  // tenth of it to spare on every side, clear of the faded edges; never closer than START, so a room with lamps only
  // beside the TV doesn't start in close-up. Worked out at the first drawing, when the picture's size is known, so a
  // narrow phone backs off further than a wide window.
  // The picture may also slide up or down (shift, a share of its height, as a shift lens does) so the TV, lamps and
  // floor spots are centred top to bottom: lamps out in the room lie below the TV on screen, and without it the top
  // of the picture would be empty wall. The camera itself doesn't move or tilt, and the shift stays as you turn.
  const START = 4.6;
  let fitPending = false;
  let center = [0, 0.7, WALL_Z];
  function fit(W, H) {
    const t = tv();
    const points = [
      [t.x - t.w / 2, t.y + t.h / 2, t.z],
      [t.x + t.w / 2, t.y + t.h / 2, t.z],
      [t.x - t.w / 2, t.y - t.h / 2, t.z],
      [t.x + t.w / 2, t.y - t.h / 2, t.z],
      ...model.lamps.flatMap((lamp) => {
        const w = world(lamp);
        return lamp.wall
          ? [[w.x, w.y, w.z]]
          : [
              [w.x, w.y, w.z],
              [w.x, 0, w.z],
            ];
      }),
    ];
    // The shift that centres everything top to bottom at this distance, if it then all fits; otherwise null.
    const fits = (dist) => {
      const seen = points.map((p) => project({ ...camera(), dist, shift: 0 }, p, W, H));
      if (!seen.every(Boolean)) return null;
      const ys = seen.map((q) => q[1]);
      const shift = clamp((H - Math.min(...ys) - Math.max(...ys)) / 2 / H, -0.3, 0.3);
      const inside = seen.every(
        (q) => q[0] >= W * 0.1 && q[0] <= W * 0.9 && q[1] + shift * H >= H * 0.1 && q[1] + shift * H <= H * 0.9,
      );
      return inside ? shift : null;
    };
    let dist = START;
    while (dist < FARTHEST && fits(dist) === null) dist *= 1.04;
    view.dist = Math.min(dist, FARTHEST);
    view.shift = fits(view.dist) ?? 0;
  }
  // Where the camera looks through the wall at when it is behind it (the wall's hole): at the TV's height, halfway from
  // the TV's middle to the middle of the TV and the lamps, at least 1 m out into the room.
  let middle = [0, 1, 1.5];
  function frameAll() {
    const t = tv();
    center = [t.x, Math.min(t.y, 0.7), WALL_Z];
    const points = [[t.x, t.y, t.z], ...model.lamps.map((lamp) => Object.values(world(lamp)))];
    const mean = [0, 1, 2].map((k) => points.reduce((sum, p) => sum + p[k], 0) / points.length);
    middle = [0, 1, 2].map((k) => (points[0][k] + mean[k]) / 2);
    middle[1] = t.y;
    middle[2] = Math.max(middle[2], WALL_Z + 1);
    view.dist = START;
    view.shift = 0;
    fitPending = true;
  }
  function camera() {
    const dist = view.dist;
    return {
      cy: Math.cos(view.yaw),
      sy: Math.sin(view.yaw),
      cp: Math.cos(view.pitch),
      sp: Math.sin(view.pitch),
      dist,
      shift: view.shift,
    };
  }
  // A point on screen: [x, y, scale, distance from the eye], or null behind the eye.
  function project(cam, p, W, H) {
    const x = p[0] - center[0];
    const y = p[1] - center[1];
    const z = p[2] - center[2];
    const x1 = x * cam.cy - z * cam.sy;
    const z1 = x * cam.sy + z * cam.cy;
    const y2 = y * cam.cp - z1 * cam.sp;
    const z2 = y * cam.sp + z1 * cam.cp;
    const depth = cam.dist - z2;
    if (depth < 0.3) return null;
    const s = (Math.min(W, H * 1.7) * 0.85) / depth;
    return [W / 2 + x1 * s, H * (0.5 + cam.shift) - y2 * s, s, depth];
  }

  // --- the grids on the floor and the wall ---
  // Each grid line is drawn in short pieces, each faded on its own, gathered by brightness and drawn one stroke per
  // level. Pieces get longer with distance from the eye (4 % of it), so grids reaching the horizon stay cheap. Where a
  // line comes within 8 px of its neighbour on screen (far away, or a surface seen edge-on) it fades, gone below 2 px,
  // so crowded lines never pile up into a bright band.
  function buildGrid(cam, W, H, ratio, eye) {
    const P = (x, y, z) => project(cam, [x, y, z], W, H);
    const D = cam.dist;
    const t = tv();
    // How much the area around the TV grows as the camera backs off.
    const grow = Math.min(2.1, Math.max(1, D / 10.3));
    const segment = 0.2 * Math.max(1, D / 10.3);
    const tvAt = P(t.x, t.y, t.z);
    const tvDepth = tvAt ? tvAt[3] : D;
    // Far lines crowd together on screen, so they are dimmed by distance; beyond twice the TV's distance (at least
    // 10 m, so zooming in doesn't pull it close) the grid hazes out, and right at the camera it fades too.
    const depthFade = (q) => {
      const k = q[3] / Math.max(tvDepth, 10);
      return Math.min(1, 1 / k) * smooth((2 - k) / 1.1) * smooth((q[3] - 0.6) / 1.2);
    };
    // With the camera behind the wall, a hole where the line from the camera to the middle of the room passes through
    // the wall (on the camera's side of the TV), pulled halfway toward the TV.
    const behind = smooth((WALL_Z + 0.5 - eye[2]) / 1.5);
    const cross = (WALL_Z - eye[2]) / (middle[2] - eye[2] || 1e-6);
    const sight = [eye[0] + cross * (middle[0] - eye[0]), eye[1] + cross * (middle[1] - eye[1])];
    const holeAt = [(sight[0] + t.x) / 2, (sight[1] + t.y) / 2];
    const holeIn = 0.15 * D;
    const holeOut = 0.62 * D;
    const hole = (p) =>
      1 - behind * smooth((holeOut - Math.hypot(p[0] - holeAt[0], p[1] - holeAt[1])) / (holeOut - holeIn));
    // The area around the TV the grids keep to, growing as the camera backs off: the floor gone by 6.2 m from the
    // TV, the wall by 4.3 m up (an oval, so it meets the floor exactly).
    const tvFloor = (p) => smooth((6.2 * grow - Math.hypot(p[0] - t.x, p[2] - WALL_Z)) / ((6.2 - 1.35) * grow));
    const tvWall = (p) => {
      const dx = p[0] - t.x;
      const r = Math.hypot(dx, p[1]);
      // The point right under the TV's middle is inside the area (and has no direction to measure along).
      if (r < 1e-6) return 1;
      const ux = dx / r;
      const uy = p[1] / r;
      const rIn = grow / Math.hypot(ux / 1.35, uy / 1.65);
      const rOut = grow / Math.hypot(ux / 6.2, uy / 4.3);
      return smooth((rOut - r) / (rOut - rIn));
    };
    // A surface seen nearly edge-on shows no surface, so its grid goes: fading from about 9 degrees, gone by 2.
    const edgeOn = (p, axis, at) => {
      const d = Math.hypot(eye[0] - p[0], eye[1] - p[1], eye[2] - p[2]) || 1;
      return smooth((Math.abs(eye[axis] - at) / d - 0.035) / 0.12);
    };
    const floorAlpha = (p, q) => 0.13 * depthFade(q) * tvFloor(p) * edgeOn(p, 1, 0);
    const wallAlpha = (p, q) => 0.13 * depthFade(q) * hole(p) * tvWall(p) * edgeOn(p, 2, WALL_Z);
    const levels = new Map();
    const line = (a, b, next, alphaAt) => {
      const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const at = (k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
      for (let k0 = 0, k1; k0 < 1; k0 = k1) {
        const p0 = at(k0);
        const fromEye = Math.hypot(p0[0] - eye[0], p0[1] - eye[1], p0[2] - eye[2]);
        k1 = Math.min(1, k0 + Math.min(3, Math.max(segment, 0.04 * fromEye)) / length);
        const q0 = P(...p0);
        const q1 = P(...at(k1));
        if (!q0 || !q1) continue;
        let alpha = alphaAt(p0, q0);
        if (!(alpha >= 0.004)) continue;
        const qn = P(p0[0] + next[0], p0[1] + next[1], p0[2] + next[2]);
        if (qn) {
          const dx = q1[0] - q0[0];
          const dy = q1[1] - q0[1];
          const gap = Math.abs(dx * (qn[1] - q0[1]) - dy * (qn[0] - q0[0])) / (Math.hypot(dx, dy) || 1e-6);
          alpha *= smooth((gap - 2) / 6);
          if (!(alpha >= 0.004)) continue;
        }
        const level = Math.round(alpha * 500);
        if (!levels.has(level)) levels.set(level, []);
        levels.get(level).push(q0[0], q0[1], q1[0], q1[1]);
      }
    };
    // Out to the horizon (three times the camera's distance); the fades alone end the grids. Half-metre squares.
    const SPAN = Math.ceil(3 * D);
    const STEP = 0.5;
    for (let x = -SPAN; x <= SPAN; x += STEP) line([x, 0, WALL_Z], [x, 0, SPAN], [STEP, 0, 0], floorAlpha);
    for (let z = WALL_Z; z <= SPAN; z += STEP) line([-SPAN, 0, z], [SPAN, 0, z], [0, 0, STEP], floorAlpha);
    for (let x = -SPAN; x <= SPAN; x += STEP) line([x, 0, WALL_Z], [x, SPAN, WALL_Z], [STEP, 0, 0], wallAlpha);
    for (let y = STEP; y < SPAN; y += STEP) line([-SPAN, y, WALL_Z], [SPAN, y, WALL_Z], [0, STEP, 0], wallAlpha);
    grid.width = canvas.width;
    grid.height = canvas.height;
    const g = grid.getContext("2d");
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.lineWidth = 1;
    for (const [level, xy] of levels) {
      g.strokeStyle = `rgba(200,212,255,${(level / 500).toFixed(3)})`;
      g.beginPath();
      for (let i = 0; i < xy.length; i += 4) {
        g.moveTo(xy[i], xy[i + 1]);
        g.lineTo(xy[i + 2], xy[i + 3]);
      }
      g.stroke();
    }
    // Faded toward the frame's edges: the sides over their outer 30 %, top and bottom over their outer 22 %.
    g.globalCompositeOperation = "destination-in";
    const edgeMask = (gradient, edge) => {
      for (const [at, a] of [
        [0, 0],
        [0.25, 0.156],
        [0.5, 0.5],
        [0.75, 0.844],
        [1, 1],
      ]) {
        gradient.addColorStop(at * edge, `rgba(0,0,0,${a})`);
        gradient.addColorStop(1 - at * edge, `rgba(0,0,0,${a})`);
      }
      return gradient;
    };
    g.fillStyle = edgeMask(g.createLinearGradient(0, 0, W, 0), 0.3);
    g.fillRect(0, 0, W, H);
    g.fillStyle = edgeMask(g.createLinearGradient(0, 0, 0, H), 0.22);
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  }

  // --- drawing ---
  const quad = (ctx, points) => {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const p of points.slice(1)) ctx.lineTo(p[0], p[1]);
    ctx.closePath();
  };
  const lampColor = (i) => (colors?.[i] ? colors[i].map((v) => clamp(v, 0, 1) * 255) : hexRgb(LAMPCOL[i % 8]));
  function draw() {
    frame = 0;
    if (!model) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const W = canvas.clientWidth;
    const H = canvas.clientHeight;
    if (!W) return;
    if (canvas.width !== Math.round(W * ratio) || canvas.height !== Math.round(H * ratio)) {
      canvas.width = Math.round(W * ratio);
      canvas.height = Math.round(H * ratio);
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (fitPending) {
      fitPending = false;
      fit(W, H);
    }
    const cam = camera();
    const P = (x, y, z) => project(cam, [x, y, z], W, H);
    const eye = [
      center[0] + cam.dist * cam.cp * cam.sy,
      center[1] + cam.dist * cam.sp,
      center[2] + cam.dist * cam.cp * cam.cy,
    ];
    Object.assign(view, { cam, eye, W, H });
    const background = ctx.createLinearGradient(0, 0, 0, H);
    background.addColorStop(0, "#272c47");
    background.addColorStop(1, "#141826");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, W, H);
    // The grid depends only on the camera and the TV, so it is built once per camera position.
    const key = [view.yaw, view.pitch, view.dist, view.shift, W, H, ratio, model.inches, center, middle].join();
    if (key !== gridKey) {
      gridKey = key;
      buildGrid(cam, W, H, ratio, eye);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(grid, 0, 0);
    ctx.restore();

    // The TV: square corners, a clean edge; selected, a yellow outline and a resize handle on each corner. Drawn
    // between the lamps on its far side (which it covers) and those on the camera's side.
    const t = tv();
    const drawTv = () => {
      const corners = [
        P(t.x - t.w / 2, t.y + t.h / 2, t.z),
        P(t.x + t.w / 2, t.y + t.h / 2, t.z),
        P(t.x + t.w / 2, t.y - t.h / 2, t.z),
        P(t.x - t.w / 2, t.y - t.h / 2, t.z),
      ];
      view.tvQuad = corners.every(Boolean) ? corners : null;
      view.corners = [];
      if (view.tvQuad) {
        quad(ctx, corners);
        ctx.fillStyle = "#0b0d16";
        ctx.fill();
        ctx.strokeStyle = "rgba(230,235,255,0.32)";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        const sheen = ctx.createLinearGradient(corners[0][0], corners[0][1], corners[2][0], corners[2][1]);
        sheen.addColorStop(0, "rgba(255,255,255,0.06)");
        sheen.addColorStop(0.55, "rgba(255,255,255,0)");
        quad(ctx, corners);
        ctx.fillStyle = sheen;
        ctx.fill();
        if (sel === "tv") {
          quad(ctx, corners);
          ctx.strokeStyle = rgba(ACCENT, 1);
          ctx.lineWidth = 2;
          ctx.stroke();
          corners.forEach((q, k) => {
            ctx.fillStyle = "#fff";
            ctx.fillRect(q[0] - 3.5, q[1] - 3.5, 7, 7);
            ctx.strokeStyle = rgba(ACCENT, 1);
            ctx.lineWidth = 1.4;
            ctx.strokeRect(q[0] - 3.5, q[1] - 3.5, 7, 7);
            view.corners.push({ kind: "corner", k, x: q[0], y: q[1], r: 9, depth: -2 });
          });
        }
      }
    };

    // Lamps, far ones first: floor ring, dashed line down, dot. The selected lamp is outlined in yellow and has its
    // height handle on the right: a small white circle with an up and down arrow, joined to the dot. A lamp on the
    // wall has no ring, line or handle: it is dragged along the wall.
    const hits = [];
    const now = performance.now();
    let flashing = false;
    const placed = model.lamps
      .map((lamp, i) => [i, world(lamp)])
      .map(([i, w]) => [i, w, P(w.x, w.y, w.z)])
      .filter(([, , p]) => p)
      .sort((a, b) => b[2][3] - a[2][3]);
    const beyondTv = ([, w]) => (eye[2] - t.z) * (w.z - t.z) < 0;
    const order = [...placed.filter(beyondTv), "tv", ...placed.filter((l) => !beyondTv(l))];
    for (const item of order) {
      if (item === "tv") {
        drawTv();
        continue;
      }
      const [i, w, p] = item;
      const lamp = model.lamps[i];
      const c = lampColor(i);
      const picked = sel === i;
      const foot = lamp.wall ? null : P(w.x, 0, w.z);
      if (foot) {
        const ring = [];
        for (let k = 0; k <= 28; k++) {
          const a = (k / 28) * Math.PI * 2;
          ring.push(P(w.x + Math.cos(a) * 0.14, 0, w.z + Math.sin(a) * 0.14));
        }
        if (ring.every(Boolean)) {
          quad(ctx, ring);
          ctx.strokeStyle = picked ? rgba(ACCENT, 0.95) : rgba(c, 0.8);
          ctx.lineWidth = picked ? 1.8 : 1.3;
          ctx.stroke();
          ctx.fillStyle = picked ? rgba(ACCENT, 0.16) : rgba(c, 0.18);
          ctx.fill();
          const r = Math.max(...ring.map((q) => Math.hypot(q[0] - foot[0], q[1] - foot[1])));
          hits.push({ i, kind: "ring", x: foot[0], y: foot[1], r: r + 4, depth: foot[3] });
        }
        ctx.strokeStyle = picked ? rgba(ACCENT, 0.7) : "rgba(230,235,255,0.35)";
        ctx.lineWidth = picked ? 1.4 : 1;
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(foot[0], foot[1]);
        ctx.lineTo(p[0], p[1]);
        ctx.stroke();
        ctx.setLineDash([]);
        hits.push({ i, kind: "stem", x: p[0], y: p[1], x0: foot[0], y0: foot[1], r: 6, depth: (foot[3] + p[3]) / 2 });
      }
      const r = Math.max(4.5, Math.min(11, p[2] * 0.075));
      // "Light this lamp": two rings spreading out from the dot while the lamp blinks.
      const since = (now - (lamp.flash || -1e9)) / 1000;
      if (since < 1.8) {
        flashing = true;
        for (const lag of [0, 0.35]) {
          const k = ((since - lag) % 0.9) / 0.9;
          if (since < lag) continue;
          ctx.beginPath();
          ctx.arc(p[0], p[1], r + 3 + k * 22, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255,255,255,${(0.7 * (1 - k)).toFixed(3)})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
      ctx.beginPath();
      ctx.arc(p[0], p[1], r + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(10,12,22,0.85)";
      ctx.fill();
      if (picked) {
        ctx.beginPath();
        ctx.arc(p[0], p[1], r + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = rgba(ACCENT, 1);
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fillStyle = rgba(c, 1);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = "rgba(245,247,255,0.9)";
      ctx.stroke();
      hits.push({ i, kind: "dot", x: p[0], y: p[1], r: r + 5, depth: p[3] });
      if (picked && !lamp.wall) {
        const hx = p[0] + r + 19;
        const hy = p[1];
        ctx.beginPath();
        ctx.moveTo(p[0] + r + 4.5, hy);
        ctx.lineTo(hx - 9, hy);
        ctx.strokeStyle = rgba(ACCENT, 1);
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, hy, 9, 0, Math.PI * 2);
        ctx.fillStyle = "#fff";
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(hx - 3.5, hy - 2);
        ctx.lineTo(hx, hy - 5.5);
        ctx.lineTo(hx + 3.5, hy - 2);
        ctx.moveTo(hx, hy - 5.5);
        ctx.lineTo(hx, hy + 5.5);
        ctx.moveTo(hx - 3.5, hy + 2);
        ctx.lineTo(hx, hy + 5.5);
        ctx.lineTo(hx + 3.5, hy + 2);
        ctx.strokeStyle = "#222";
        ctx.lineWidth = 1.6;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.lineCap = "butt";
        ctx.lineJoin = "miter";
        hits.push({ i, kind: "handle", x: hx, y: hy, r: 11, depth: -1 });
      }
    }
    // What the pointer can grab: the TV's corners, then the selected lamp's parts, then the nearest.
    const rank = (h) => (h.i === sel ? 0 : 1);
    view.hits = [...view.corners, ...hits.sort((a, b) => rank(a) - rank(b) || a.depth - b.depth)];
    if (flashing) redraw();
    paintKeys();
  }
  const redraw = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };

  // --- editing ---
  // A pointer's ray into the room: from the eye through the point on screen (the inverse of project).
  function ray(sx, sy) {
    const cam = view.cam;
    const s0 = Math.min(view.W, view.H * 1.7) * 0.85;
    const [x1, y2, z2] = [(sx - view.W / 2) / s0, -(sy - view.H * (0.5 + view.shift)) / s0, -1];
    const y = y2 * cam.cp + z2 * cam.sp;
    const z1 = -y2 * cam.sp + z2 * cam.cp;
    return { o: view.eye, d: [x1 * cam.cy + z1 * cam.sy, y, -x1 * cam.sy + z1 * cam.cy] };
  }
  // Where the ray meets the plane through `at` with normal `n`, or null if it runs parallel or away.
  function meet(r, at, n) {
    const den = r.d[0] * n[0] + r.d[1] * n[1] + r.d[2] * n[2];
    if (Math.abs(den) < 1e-6) return null;
    const t = ((at[0] - r.o[0]) * n[0] + (at[1] - r.o[1]) * n[1] + (at[2] - r.o[2]) * n[2]) / den;
    return t > 0 ? [r.o[0] + r.d[0] * t, r.o[1] + r.d[1] * t, r.o[2] + r.d[2] * t] : null;
  }
  // Moving: a level plane at the height where the lamp was grabbed (the floor for the ring, the dot's height for the
  // dot, in between along the line), so the part under the pointer follows it exactly. A wall lamp: the wall itself.
  // The height handle: an upright plane through the lamp facing the camera.
  function plane(lamp, kind, grabY) {
    if (kind === "corner")
      return [
        [0, 0, ON_WALL],
        [0, 0, 1],
      ];
    if (kind === "wall")
      return [
        [0, 0, ON_WALL],
        [0, 0, 1],
      ];
    if (kind === "move")
      return [
        [0, grabY, 0],
        [0, 1, 0],
      ];
    const w = world(lamp);
    const n = [view.eye[0] - w.x, 0, view.eye[2] - w.z];
    const l = Math.hypot(n[0], n[2]) || 1;
    return [
      [w.x, w.y, w.z],
      [n[0] / l, 0, n[2] / l],
    ];
  }
  function dragTo(sx, sy) {
    const drag = view.drag;
    const hit = meet(ray(sx, sy), ...drag.plane);
    if (!hit) return;
    if (drag.kind === "corner") {
      // The TV grows or shrinks about its centre, staying 16:9, in whole inches. The lamps stay where they are.
      const t = tv();
      const width = 2 * Math.max(Math.abs(hit[0] - t.x), (Math.abs(hit[1] - t.y) * 16) / 9);
      resizeTV(Math.round(width / tvWidth(1)));
      return;
    }
    const lamp = model.lamps[drag.i];
    const w = world(lamp);
    if (drag.kind === "handle") w.y = clamp(hit[1] + drag.off[1], 0.05, MAX_HEIGHT);
    else if (drag.kind === "wall") {
      w.x = clamp(hit[0] + drag.off[0], -REACH, REACH);
      w.y = clamp(hit[1] + drag.off[1], 0.05, MAX_HEIGHT);
    } else {
      w.x = clamp(hit[0] + drag.off[0], -REACH, REACH);
      const z = hit[2] + drag.off[2];
      lamp.wall = z < WALL_Z + SNAP;
      w.z = lamp.wall ? ON_WALL : clamp(z, WALL_Z + SNAP, REACH);
    }
    fromWorld(lamp, w);
    edited(drag.i);
  }
  function resizeTV(inches) {
    inches = clamp(inches, 20, 150);
    if (inches === model.inches) return;
    // Keep every lamp where it is in the room: its Hue units scale with the TV.
    const kept = model.lamps.map(world);
    model.inches = inches;
    model.lamps.forEach((lamp, i) => fromWorld(lamp, kept[i]));
    edited("tv");
  }
  function edited(what) {
    if (what !== "tv") model.lamps[what].touched = true;
    showList();
    redraw();
    onEdit?.(model);
  }

  // --- the list beside the view: the TV, then the lamps, each with its color as a key ---
  const field = (label, key, step, unit, note = "") =>
    `<label class="rvfield">${label}<span class="rvunit"><input type="number" step="${step}" data-f="${key}">` +
    `<span>${unit}</span></span>${note ? `<small>${note}</small>` : ""}</label>`;
  function buildList() {
    list.innerHTML =
      `<div class="rvobj" data-k="tv"><button class="rvhead" type="button" aria-expanded="false">` +
      `<span class="rvkey tv"></span><span class="rvname">TV</span><span class="rvmeta" data-meta></span>` +
      `<span class="rvchev"></span></button><div class="rvbody" hidden>` +
      field("Screen size", "size", 1, "in", "Diagonal") +
      `</div></div>` +
      model.lamps
        .map(
          (lamp, i) =>
            `<div class="rvobj" data-k="${i}"><button class="rvhead" type="button" aria-expanded="false">` +
            `<span class="rvkey"></span><span class="rvname">${esc(lamp.name)}</span><span class="rvchev"></span>` +
            `</button><div class="rvbody" hidden>` +
            field("Horizontal offset", "x", 0.05, "m", "Negative = left") +
            field("Out from the wall", "z", 0.05, "m") +
            field("Height", "y", 0.05, "m") +
            `<label class="chk"><input type="checkbox" data-f="wall"> On the wall</label>` +
            `<div class="rvbtns"><button class="btn small" type="button" data-f="light">Identify</button>` +
            `<button class="btn small" type="button" data-f="reset" hidden>Reset to Hue position</button></div>` +
            `<div class="help rvmsg" data-msg></div></div></div>`,
        )
        .join("");
    showList();
  }
  function showList() {
    hint.innerHTML =
      sel === null
        ? `<span class="by-touch">Tap</span><span class="by-mouse">Click</span> a lamp or the TV to edit it`
        : sel === "tv"
          ? "Drag a corner to resize the TV"
          : model.lamps[sel].wall
            ? "Drag the lamp along the wall. Untick On the wall to stand it in the room"
            : "Drag the lamp to move it, or its handle to change its height";
    for (const obj of list.children) {
      const k = obj.dataset.k === "tv" ? "tv" : +obj.dataset.k;
      const open = k === sel;
      obj.classList.toggle("open", open);
      obj.querySelector(".rvhead").setAttribute("aria-expanded", open);
      obj.querySelector(".rvbody").hidden = !open;
    }
    list.querySelector('[data-k="tv"] [data-meta]').textContent = `${model.inches}″`;
    const body = list.querySelector(".rvobj.open .rvbody");
    if (!body) return;
    const put = (f, v) => {
      const input = body.querySelector(`[data-f="${f}"]`);
      if (input && document.activeElement !== input) input.value = v;
    };
    if (sel === "tv") return put("size", model.inches);
    const lamp = model.lamps[sel];
    const w = world(lamp);
    put("x", w.x.toFixed(2));
    put("z", lamp.wall ? "0.00" : (w.z - WALL_Z).toFixed(2));
    put("y", w.y.toFixed(2));
    body.querySelector('[data-f="z"]').disabled = lamp.wall;
    body.querySelector('[data-f="wall"]').checked = lamp.wall;
    const atHue =
      lamp.wall === lamp.hueWall && [lamp.x, lamp.y, lamp.z].every((v, k) => Math.abs(v - lamp.hue[k]) < 1e-3);
    body.querySelector('[data-f="reset"]').hidden = atHue;
  }
  function paintKeys() {
    list.querySelectorAll('.rvobj:not([data-k="tv"]) .rvkey').forEach((key, i) => {
      key.style.background = rgba(lampColor(i), 1);
    });
  }
  const choose = (k) => {
    sel = k;
    showList();
    redraw();
  };
  list.addEventListener("click", async (e) => {
    const head = e.target.closest(".rvhead");
    if (head) {
      const k = head.parentElement.dataset.k === "tv" ? "tv" : +head.parentElement.dataset.k;
      return choose(sel === k ? null : k);
    }
    const lamp = model.lamps[sel];
    if (e.target.dataset.f === "reset") {
      [lamp.x, lamp.y, lamp.z] = lamp.hue;
      lamp.wall = lamp.hueWall;
      edited(sel);
    } else if (e.target.dataset.f === "light") {
      const msg = list.querySelector(".rvobj.open [data-msg]");
      msg.textContent = "";
      try {
        await onIdentify?.(lamp);
        lamp.flash = performance.now();
        redraw();
      } catch (error) {
        msg.textContent = error.message;
      }
    }
  });
  list.addEventListener("input", (e) => {
    const f = e.target.dataset.f;
    const v = parseFloat(e.target.value);
    if (!Number.isFinite(v)) return;
    if (f === "size") return resizeTV(Math.round(v));
    const lamp = model.lamps[sel];
    if (!lamp || !["x", "y", "z"].includes(f)) return;
    const w = world(lamp);
    if (f === "x") w.x = clamp(v, -REACH, REACH);
    if (f === "y") w.y = clamp(v, 0.05, MAX_HEIGHT);
    if (f === "z") w.z = WALL_Z + clamp(v, SNAP, REACH);
    fromWorld(lamp, w);
    edited(sel);
  });
  list.addEventListener("change", (e) => {
    if (e.target.dataset.f !== "wall") return;
    const lamp = model.lamps[sel];
    const w = world(lamp);
    lamp.wall = e.target.checked;
    w.z = lamp.wall ? ON_WALL : WALL_Z + 0.6;
    fromWorld(lamp, w);
    edited(sel);
  });

  // --- pointer: a tap selects; dragging a selected lamp moves it, anything else turns the view; pinch or the wheel
  // zooms ---
  const touches = new Map();
  let start = null;
  let pinch = null;
  let press = null;
  const local = (e) => {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  };
  const toSegment = (x, y, ax, ay, bx, by) => {
    const dx = bx - ax;
    const dy = by - ay;
    const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return [Math.hypot(ax + dx * t - x, ay + dy * t - y), t];
  };
  const inTV = (x, y) => {
    const q = view.tvQuad;
    if (!q) return false;
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++)
      if (q[i][1] > y !== q[j][1] > y && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0])
        inside = !inside;
    return inside;
  };
  // What the pointer is on: a finger gets a bigger target than a mouse. Only the selected lamp's line counts, so a
  // stray line never takes a drag meant to turn the view.
  const under = (e) => {
    const [x, y] = local(e);
    const extra = e.pointerType === "touch" ? 10 : 0;
    for (const h of view.hits) {
      if (h.kind === "stem") {
        if (h.i !== sel) continue;
        const [d, t] = toSegment(x, y, h.x0, h.y0, h.x, h.y);
        if (d <= h.r + extra) return { ...h, along: t };
      } else if (Math.hypot(h.x - x, h.y - y) <= h.r + extra) return h;
    }
    return inTV(x, y) ? { tv: true } : null;
  };
  canvas.addEventListener("pointerdown", (e) => {
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    canvas.setPointerCapture(e.pointerId);
    if (touches.size === 1) {
      const h = under(e);
      press = [e.clientX, e.clientY, h];
      const [sx, sy] = local(e);
      if (h?.kind === "corner") {
        view.drag = { kind: "corner", plane: plane(null, "corner") };
        start = null;
      } else if (h && !h.tv && h.i === sel) {
        const lamp = model.lamps[h.i];
        const w = world(lamp);
        const kind = h.kind === "handle" ? "handle" : lamp.wall ? "wall" : "move";
        const grabY = h.kind === "ring" ? 0 : h.kind === "stem" ? w.y * h.along : w.y;
        const drag = { i: h.i, kind, plane: plane(lamp, kind, grabY) };
        const hit = meet(ray(sx, sy), ...drag.plane);
        drag.off = hit ? [w.x - hit[0], w.y - hit[1], w.z - hit[2]] : [0, 0, 0];
        view.drag = drag;
        start = null;
      } else start = [e.clientX, e.clientY, view.yaw, view.pitch];
    }
    if (touches.size === 2) {
      const [a, b] = [...touches.values()];
      pinch = [Math.hypot(a[0] - b[0], a[1] - b[1]), view.dist];
      start = null;
      view.drag = null;
      press = null;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId)) {
      const h = under(e);
      canvas.style.cursor = !h
        ? ""
        : h.kind === "corner"
          ? h.k % 2
            ? "nesw-resize"
            : "nwse-resize"
          : h.tv || h.i !== sel
            ? "pointer"
            : h.kind === "handle"
              ? "ns-resize"
              : "move";
      return;
    }
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch && touches.size === 2) {
      const [a, b] = [...touches.values()];
      view.dist = clamp((pinch[1] * pinch[0]) / Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), NEAREST, FARTHEST);
    } else if (view.drag) dragTo(...local(e));
    else if (start) {
      view.yaw = start[2] + (e.clientX - start[0]) * 0.006;
      view.pitch = clamp(start[3] + (e.clientY - start[1]) * 0.004, 0.02, 1.5);
    }
    redraw();
  });
  const end = (e) => {
    // A tap (no drag): select the lamp or TV under it, or clear the selection on empty space.
    if (press && !view.drag && touches.size === 1 && Math.hypot(e.clientX - press[0], e.clientY - press[1]) < 5) {
      const h = press[2];
      choose(!h ? null : h.tv || h.kind === "corner" ? "tv" : h.i);
    }
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (!touches.size) {
      start = null;
      press = null;
      view.drag = null;
    }
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      view.dist = clamp(view.dist * Math.exp(e.deltaY * 0.0012), NEAREST, FARTHEST);
      redraw();
    },
    { passive: false },
  );
  canvas.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") view.yaw -= 0.08;
    else if (e.key === "ArrowRight") view.yaw += 0.08;
    else if (e.key === "ArrowUp") view.pitch = Math.min(1.5, view.pitch + 0.05);
    else if (e.key === "ArrowDown") view.pitch = Math.max(0.02, view.pitch - 0.05);
    else if (e.key === "+" || e.key === "=") view.dist = Math.max(NEAREST, view.dist / 1.12);
    else if (e.key === "-") view.dist = Math.min(FARTHEST, view.dist * 1.12);
    else if (e.key === "Escape") return choose(null);
    else return;
    e.preventDefault();
    redraw();
  });
  new ResizeObserver(redraw).observe(canvas);

  return {
    // Show an area: {inches, lamps: [{channel, name, x, y, z, wall, hue, hueWall}]}. `keepView` keeps the camera
    // and the selection, as when the same area comes back after Apply.
    load(next, keepView = false) {
      model = next;
      if (!keepView) {
        sel = null;
        frameAll();
      }
      gridKey = null;
      buildList();
      redraw();
    },
    // The lamps' live colors (0 to 1), or null for their key colors.
    colors(next) {
      const changed = JSON.stringify(next) !== JSON.stringify(colors);
      colors = next;
      if (changed) redraw();
    },
  };
}
