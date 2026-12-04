// The room as the Tuning and Home pages draw it: a lit model with the TV and the lamps, seen from a corner or the front.
import { css, LAMPCOL } from "./shared.js";

// Room units are Hue's: x from -1 (left) to 1 (right), y from -1 (your side) to 1 (the TV wall), z from -1 (floor)
// to 1 (ceiling). Heights are drawn scaled by ZF, since rooms are wider than tall.
export const ZF = 0.55;
// "room": the room cut open at a corner and seen from above at an angle, like an isometric drawing (the camera is
// far away, so there is little perspective), without the near and right walls. "front": straight at the TV wall from
// your seat, without the near wall. Neither shows the ceiling.
const VIEWS = {
  room: { look: [0, 0.1, -0.15], yaw: Math.PI / 4, pitch: (32 * Math.PI) / 180, dist: 9, cut: "corner" },
  front: { look: [0, 0.25, -0.12], yaw: 0, pitch: (13 * Math.PI) / 180, dist: 3.4, cut: "near" },
};
export let VIEW = "room";
try {
  VIEW = localStorage.getItem("lighterr-view") in VIEWS ? localStorage.getItem("lighterr-view") : "room";
} catch {}
// The camera's position, its forward, right and up unit vectors, and the faces drawn in this view.
let CAMP, FWD, RIGHT, UP, FACES;
const norm = (v) => {
  const length = Math.hypot(...v);
  return v.map((component) => component / length);
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
let CAMC = null;
// With `keep`, the view is remembered as the Tuning page's choice.
export function setView(name, keep = true) {
  const view = VIEWS[name];
  VIEW = name;
  if (keep)
    try {
      localStorage.setItem("lighterr-view", name);
    } catch {}
  CAMP = [
    view.look[0] + view.dist * Math.sin(view.yaw) * Math.cos(view.pitch),
    view.look[1] - view.dist * Math.cos(view.yaw) * Math.cos(view.pitch),
    view.look[2] + view.dist * Math.sin(view.pitch),
  ];
  FWD = norm(view.look.map((x, i) => x - CAMP[i]));
  RIGHT = norm(cross(FWD, [0, 0, 1]));
  UP = cross(RIGHT, FWD);
  const tvWall = [
    [-1, 1, -ZF],
    [1, 1, -ZF],
    [1, 1, ZF],
    [-1, 1, ZF],
  ];
  const leftWall = [
    [-1, -1, -ZF],
    [-1, 1, -ZF],
    [-1, 1, ZF],
    [-1, -1, ZF],
  ];
  const rightWall = [
    [1, -1, -ZF],
    [1, 1, -ZF],
    [1, 1, ZF],
    [1, -1, ZF],
  ];
  const floor = [
    [-1, -1, -ZF],
    [1, -1, -ZF],
    [1, 1, -ZF],
    [-1, 1, -ZF],
  ];
  FACES = view.cut === "corner" ? [tvWall, leftWall, floor] : [tvWall, leftWall, rightWall, floor];
  CAMC = null;
  GEO = null;
}
// The focal length and center that make the room fill a W x H canvas.
function camera(W, H) {
  if (CAMC && CAMC.W === W && CAMC.H === H) return CAMC;
  const projected = [];
  for (const corner of FACES.flat()) {
    const offset = [corner[0] - CAMP[0], corner[1] - CAMP[1], corner[2] - CAMP[2]];
    const depth = dot(offset, FWD);
    projected.push([dot(offset, RIGHT) / depth, dot(offset, UP) / depth]);
  }
  const xs = projected.map((point) => point[0]);
  const ys = projected.map((point) => point[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const f = Math.min((0.98 * W) / (x1 - x0), (0.95 * H) / (y1 - y0));
  return (CAMC = { W, H, f, cx: W / 2 - ((x0 + x1) / 2) * f, cy: H / 2 + ((y0 + y1) / 2) * f });
}
// Maps a room point to canvas [x, y, pixels per room unit at that distance].
export function projector(W, H) {
  const { f, cx, cy } = camera(W, H);
  return (x, y, z) => {
    const offset = [x - CAMP[0], y - CAMP[1], z - CAMP[2]];
    const depth = dot(offset, FWD);
    return [cx + (dot(offset, RIGHT) / depth) * f, cy - (dot(offset, UP) / depth) * f, f / depth];
  };
}
// The direction (not normalized) from the camera through a canvas pixel.
export function unproject(W, H, px, py) {
  const { f, cx, cy } = camera(W, H);
  const sx = (px - cx) / f;
  const sy = (cy - py) / f;
  return FWD.map((v, i) => v + sx * RIGHT[i] + sy * UP[i]);
}
// Where a ray from the camera meets the plane where coordinate `axis` is `value`; null if behind the camera.
export const hitPlane = (dir, axis, value) => {
  const t = (value - CAMP[axis]) / dir[axis];
  return t > 0 ? CAMP.map((coord, i) => coord + t * dir[i]) : null;
};
// Physically based lighting. What each pixel sees (point, normal, albedo) is ray-cast once per canvas size; each frame
// only sums the light. Every lamp and a few patches of the TV screen light a surface by cos(angle) / distance²,
// added in linear light, then tone-mapped (Reinhard) and gamma-encoded.
const RS = 2; // light at half resolution, scaled up smoothly
let GEO = null; // the Tuning preview's geometry, for its canvas size and view
setView(VIEW);
// The geometry for a W x H canvas in this view, worked out again only when either changes.
export function geometryFor(W, H) {
  if (!GEO || GEO.W !== W || GEO.H !== H) GEO = geometry(W, H);
  return GEO;
}
// Per pixel (at 1/RS resolution): the room point it sees (P), the face it hits (N, an index into NORM; -1 for none)
// and the face's albedo (A).
function geometry(W, H) {
  const w = Math.round(W / RS);
  const h = Math.round(H / RS);
  const cam = camera(W, H);
  const f = cam.f / RS;
  const cx = cam.cx / RS;
  const cy = cam.cy / RS;
  const P = new Float32Array(w * h * 3);
  const N = new Int8Array(w * h);
  const A = new Float32Array(w * h);
  // TV wall, left wall, right wall, floor (facing into the room)
  const NORM = [
    [0, -1, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 0, 1],
  ];
  const ALB = [0.62, 0.55, 0.55, 0.34];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const sx = (i - cx) / f;
      const sy = (cy - j) / f;
      const k = j * w + i;
      const dx = FWD[0] + sx * RIGHT[0] + sy * UP[0];
      const dy = FWD[1] + sx * RIGHT[1] + sy * UP[1];
      const dz = FWD[2] + sx * RIGHT[2] + sy * UP[2];
      let nearest = 1e9;
      let face = -1;
      // A little past the edges still counts: the exact outline is clipped later.
      const tryHit = (t, id) => {
        if (t <= 0 || t >= nearest) return;
        const x = CAMP[0] + dx * t;
        const y = CAMP[1] + dy * t;
        const z = CAMP[2] + dz * t;
        if (x < -1.015 || x > 1.015 || y < -1.015 || y > 1.015 || z < -ZF - 0.015 || z > ZF + 0.015) return;
        nearest = t;
        face = id;
      };
      if (dy > 0) tryHit((1 - CAMP[1]) / dy, 0);
      if (dx < 0) tryHit((-1 - CAMP[0]) / dx, 1);
      if (dx > 0) tryHit((1 - CAMP[0]) / dx, 2);
      if (dz < 0) tryHit((-ZF - CAMP[2]) / dz, 3);
      N[k] = face;
      if (face < 0) continue;
      P[k * 3] = CAMP[0] + dx * nearest;
      P[k * 3 + 1] = CAMP[1] + dy * nearest;
      P[k * 3 + 2] = CAMP[2] + dz * nearest;
      A[k] = ALB[face];
    }
  return {
    W,
    H,
    w,
    h,
    P,
    N,
    A,
    NORM,
    img: new ImageData(w, h),
    cv: Object.assign(document.createElement("canvas"), { width: w, height: h }),
  };
}
// The screen on the TV wall, in room units.
export const TV = { x0: -0.46, x1: 0.46, top: 0.42 };
export const TVW = TV.x1 - TV.x0;
export const TVH = (TVW * 9) / 16;
export const TVZ = TV.top * ZF;
export const GUIDE_W = 1.5; // the snap guides' width (canvas pixels)
const BEZEL_W = 3.5; // the TV border's width (canvas pixels)
// Where a lamp's light comes from.
const bulbWorld = (channel) => [
  Math.max(-0.95, Math.min(0.95, channel.x)),
  Math.min(0.86, channel.y),
  Math.max(-ZF + 0.06, Math.min(ZF - 0.06, channel.z * ZF)),
];
export const WALLD = 0.999; // where a wall lamp is drawn: on its wall (its light comes from a little in front)
// Where a lamp is drawn.
export const bulbAt = (channel) => {
  const source = bulbWorld(channel);
  if (channel.mount !== "wall") return source;
  return Math.abs(channel.y) >= Math.abs(channel.x)
    ? [Math.max(-WALLD, Math.min(WALLD, channel.x)), Math.sign(channel.y || 1) * WALLD, source[2]]
    : [Math.sign(channel.x || 1) * WALLD, Math.max(-WALLD, Math.min(WALLD, channel.y)), source[2]];
};
// Lights the room into geo.cv from the lamps ({ x, y, z, rgb } each) and the TV's picture.
export function light(geo, lamps, tvGrid) {
  // Light sources: position, linear color × power, emitting direction (or null).
  const sources = [];
  const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  lamps.forEach((lamp) => sources.push([...bulbWorld(lamp), ...lamp.rgb.map((v) => toLinear(v) * 0.16), null]));
  // The TV: six patches of its picture, each a small light facing into the room.
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 3; col++) {
      const gx = Math.floor(((col + 0.5) / 3) * 16);
      const gy = Math.floor(((row + 0.5) / 2) * 9);
      const pixel = tvGrid[gy][gx];
      sources.push([
        TV.x0 + ((col + 0.5) / 3) * TVW,
        0.99,
        TVZ - ((row + 0.5) / 2) * TVH,
        ...pixel.map((v) => toLinear(v / 255) * 0.035),
        [0, -1, 0],
      ]);
    }
  const { w, h, P, N, A, NORM, img } = geo;
  const data = img.data;
  const ambient = 0.006;
  const count = sources.length;
  // Flat, ten numbers per source: x y z, r g b, 1 if directed, then the direction.
  const flat = new Float32Array(count * 10);
  sources.forEach((source, i) => {
    flat.set(source.slice(0, 6), i * 10);
    if (source[6]) {
      flat[i * 10 + 6] = 1;
      flat.set(source[6], i * 10 + 7);
    }
  });
  const NX = NORM.map((normal) => normal[0]);
  const NY = NORM.map((normal) => normal[1]);
  const NZ = NORM.map((normal) => normal[2]);
  const encode = (v) => {
    const x = v * 2.2;
    const t = x / (1 + x);
    return 255 * (t <= 0.0031308 ? 12.92 * t : 1.055 * Math.pow(t, 1 / 2.4) - 0.055);
  };
  for (let k = 0, pixels = w * h; k < pixels; k++) {
    const face = N[k];
    const offset = k * 4;
    if (face < 0) {
      data[offset] = data[offset + 1] = data[offset + 2] = data[offset + 3] = 0;
      continue;
    }
    data[offset + 3] = 255;
    const px = P[k * 3];
    const py = P[k * 3 + 1];
    const pz = P[k * 3 + 2];
    const nx = NX[face];
    const ny = NY[face];
    const nz = NZ[face];
    let red = ambient;
    let green = ambient;
    let blue = ambient;
    for (let q = 0; q < count * 10; q += 10) {
      const vx = flat[q] - px;
      const vy = flat[q + 1] - py;
      const vz = flat[q + 2] - pz;
      const dist2 = vx * vx + vy * vy + vz * vz + 0.02;
      const inv = 1 / Math.sqrt(dist2);
      let cos = (vx * nx + vy * ny + vz * nz) * inv;
      if (cos <= 0) continue;
      // A directed source (a patch of the screen) also weakens with the angle it emits at.
      if (flat[q + 6]) {
        const cosEmit = -(vx * flat[q + 7] + vy * flat[q + 8] + vz * flat[q + 9]) * inv;
        if (cosEmit <= 0) continue;
        cos *= cosEmit;
      }
      const strength = cos / dist2;
      red += flat[q + 3] * strength;
      green += flat[q + 4] * strength;
      blue += flat[q + 5] * strength;
    }
    const albedo = A[k];
    data[offset] = encode(red * albedo);
    data[offset + 1] = encode(green * albedo);
    data[offset + 2] = encode(blue * albedo);
  }
  geo.cv.getContext("2d").putImageData(img, 0, 0);
}
export const tvPt = (project, u, v) => project(TV.x0 + u * TVW, 0.999, TVZ - v * TVH);
// The TV: a black border, the picture goes inside.
export function tvFrame(ctx, project) {
  const corners = [tvPt(project, 0, 0), tvPt(project, 1, 0), tvPt(project, 1, 1), tvPt(project, 0, 1)];
  ctx.beginPath();
  corners.forEach((corner, n) => (n ? ctx.lineTo(corner[0], corner[1]) : ctx.moveTo(corner[0], corner[1])));
  ctx.closePath();
  ctx.fillStyle = "#050506";
  ctx.fill();
  // Half of the line lies under the picture.
  ctx.lineWidth = 2 * BEZEL_W;
  ctx.lineJoin = "miter";
  ctx.strokeStyle = "#050506";
  ctx.stroke();
}
// How far the TV's border reaches out from the picture, in room units (x at the sides, z at top and bottom).
export function bezelEdge(project) {
  // Pixels per room unit across the edge a-b; c is a point `step` room units out from it.
  const pixelsPerUnit = (a, b, c, step) => {
    const ab = [b[0] - a[0], b[1] - a[1]];
    return Math.abs(ab[0] * (c[1] - a[1]) - ab[1] * (c[0] - a[0])) / Math.hypot(...ab) / step;
  };
  const step = 0.01;
  const midZ = TVZ - TVH / 2;
  return {
    x:
      BEZEL_W /
      pixelsPerUnit(
        project(TV.x0, 0.999, TVZ),
        project(TV.x0, 0.999, TVZ - TVH),
        project(TV.x0 - step, 0.999, midZ),
        step,
      ),
    z:
      BEZEL_W /
      pixelsPerUnit(project(TV.x0, 0.999, TVZ), project(TV.x1, 0.999, TVZ), project(0, 0.999, TVZ + step), step),
  };
}
// The visible faces as one path: the room's exact outline.
export function outline(ctx, project) {
  ctx.beginPath();
  for (const face of FACES) {
    face.forEach((corner, i) => {
      const [x, y] = project(...corner);
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.closePath();
  }
}
// The faces' edges, so the room shows even where no light falls.
export function roomEdges(ctx, project) {
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.strokeStyle = "rgba(255,255,255,.22)";
  ctx.lineWidth = 1.2;
  for (const face of FACES)
    face.forEach((corner, i) => {
      const [x0, y0] = project(...corner);
      const [x1, y1] = project(...face[(i + 1) % 4]);
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    });
  ctx.stroke();
}
// The lamps in the room, nearer ones last: freestanding ones on a stand, ceiling ones on a cord, wall ones on their
// wall. Returns the hit areas of the bulbs and of the selected lamp's height handle.
export function drawBulbs(ctx, project, channels, colors, selected = null) {
  const bulbs = [];
  let handle = null;
  channels
    .map((channel, i) => [channel, i])
    .map(([channel, i]) => {
      const [wx, wy, wz] = bulbAt(channel);
      const screen = project(wx, wy, wz);
      return { channel, i, screen, floor: project(wx, wy, -ZF) };
    })
    .sort((a, b) => a.screen[2] - b.screen[2])
    .forEach(({ channel, i, screen, floor }) => {
      const rgb = colors[i];
      const peak = Math.max(...rgb);
      const [x, y, scale] = screen;
      const radius = Math.max(4, scale * 0.035);
      const tint = rgb.map((v) => (peak ? v / peak : 1));
      if ((channel.mount || "free") === "free") {
        // A stand down to the floor; a ceiling lamp hangs from a cord.
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(floor[0], floor[1]);
        ctx.strokeStyle = "rgba(255,255,255,.28)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(floor[0], floor[1], radius * 0.9, radius * 0.35, 0, 0, 7);
        ctx.fillStyle = "rgba(0,0,0,.35)";
        ctx.fill();
      } else if (channel.mount === "ceiling") {
        const [wx, wy] = bulbWorld(channel);
        const cordTop = project(wx, wy, ZF);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(cordTop[0], cordTop[1]);
        ctx.strokeStyle = "rgba(255,255,255,.28)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 6);
      glow.addColorStop(0, `rgba(${tint.map((v) => Math.round(v * 255)).join(",")},${0.55 * peak})`);
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(x - radius * 6, y - radius * 6, radius * 12, radius * 12);
      ctx.restore();
      const core = ctx.createRadialGradient(x, y, 0, x, y, radius);
      core.addColorStop(0, "#fff");
      core.addColorStop(0.5, css(tint.map((v) => 0.55 + 0.45 * v)));
      core.addColorStop(1, css(tint.map((v) => v * Math.max(0.35, peak))));
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 7);
      ctx.fillStyle = core;
      ctx.fill();
      bulbs.push({ i, x, y, r: Math.max(radius * 2, 14) });
      if (selected === i) {
        ctx.beginPath();
        ctx.arc(x, y, radius + 7, 0, 7);
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fff";
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        if ((channel.mount || "free") === "free") {
          // A freestanding lamp gets a handle for its height.
          const hx = x + radius + 22;
          const hy = y;
          ctx.beginPath();
          ctx.arc(hx, hy, 10, 0, 7);
          ctx.fillStyle = "#fff";
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = LAMPCOL[i % 8];
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(hx, hy - 6);
          ctx.lineTo(hx - 4, hy - 1.5);
          ctx.moveTo(hx, hy - 6);
          ctx.lineTo(hx + 4, hy - 1.5);
          ctx.moveTo(hx, hy - 6);
          ctx.lineTo(hx, hy + 6);
          ctx.moveTo(hx, hy + 6);
          ctx.lineTo(hx - 4, hy + 1.5);
          ctx.moveTo(hx, hy + 6);
          ctx.lineTo(hx + 4, hy + 1.5);
          ctx.strokeStyle = "#222";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          handle = { i, x: hx, y: hy, r: 12 };
        }
      }
      ctx.font = "700 12px system-ui";
      ctx.textAlign = "center";
      const labelY = y + radius + 15;
      ctx.fillStyle = "#000b";
      ctx.fillText(i + 1, x + 1, labelY + 1);
      ctx.fillStyle = LAMPCOL[i % 8];
      ctx.fillText(i + 1, x, labelY);
      ctx.textAlign = "start";
    });
  return { bulbs, handle };
}
// The room for Home, with its lamps lit in their current colors; always the room view, whatever Tuning shows.
export function drawRoom(canvas, area, colors) {
  const previous = VIEW;
  if (previous !== "room") setView("room", false);
  try {
    drawRoomView(canvas, area, colors);
  } finally {
    if (previous !== "room") setView(previous, false);
  }
}
function drawRoomView(canvas, area, colors) {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext("2d");
  const project = projector(W, H);
  if (!canvas._geo || canvas._geo.W !== W || canvas._geo.H !== H) canvas._geo = geometry(W, H);
  // The TV shows a dark picture.
  light(
    canvas._geo,
    area.channels.map((channel, i) => ({ x: channel.x, y: channel.y, z: channel.z, rgb: colors[i] })),
    Array.from({ length: 9 }, () => Array.from({ length: 16 }, () => [18, 20, 24])),
  );
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true;
  ctx.save();
  outline(ctx, project);
  ctx.clip();
  ctx.drawImage(canvas._geo.cv, 0, 0, W, H);
  ctx.restore();
  roomEdges(ctx, project);
  tvFrame(ctx, project);
  const screen = [tvPt(project, 0, 0), tvPt(project, 1, 0), tvPt(project, 1, 1), tvPt(project, 0, 1)];
  ctx.beginPath();
  ctx.moveTo(screen[0][0], screen[0][1]);
  screen.slice(1).forEach((corner) => ctx.lineTo(corner[0], corner[1]));
  ctx.closePath();
  ctx.fillStyle = "#0b0c0e";
  ctx.fill();
  drawBulbs(ctx, project, area.channels, colors);
}
