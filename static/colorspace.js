// Color spaces for the Calibration page's chart: linear sRGB, CIE 1931 xy, CIE 1976 u'v' and Oklab, the spectral
// locus, the sRGB gamut and the line warm and cool whites lie on.

// Color math: linear sRGB, CIE 1931 xy, CIE 1976 u'v', Oklab.
export const M = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
];
const MI = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
];
export const mul = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
export const xyToUv = ([x, y]) => {
  const d = -2 * x + 12 * y + 3;
  return [(4 * x) / d, (9 * y) / d];
};
const uvToXy = ([u, v]) => {
  const d = 6 * u - 16 * v + 12;
  return [(9 * u) / d, (4 * v) / d];
};
export const uvOfLin = (lin) => {
  const [X, Y, Z] = mul(M, lin),
    s = X + 15 * Y + 3 * Z;
  return [(4 * X) / s, (9 * Y) / s];
};
export const linOfUv = (uv) => {
  const [x, y] = uvToXy(uv);
  return mul(MI, [x / y, 1, (1 - x - y) / y]);
};
export const enc = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
export const toOklab = ([r, g, b]) => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
export const fromOklab = ([L, a, b]) => {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3,
    m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};
export const lch = (L, C, h) => [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];
// A linear color as sRGB hex, clipped into sRGB.
export const hexOfLin = (lin) => {
  let c = lin.map((v) => Math.max(0, v));
  const top = Math.max(...c);
  if (top > 1) c = c.map((v) => v / top);
  return (
    "#" +
    c
      .map((v) =>
        Math.round(enc(v) * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
};
export const uvHex = (uv, Y) => hexOfLin(linOfUv(uv).map((v) => v * Y));
// The spectral locus (CIE 1931 2° observer), nm: x, y; and a smooth curve through it (centripetal Catmull-Rom).
export const LOCUS = [
  [380, 0.1741, 0.005],
  [420, 0.1714, 0.0051],
  [430, 0.1689, 0.0069],
  [440, 0.1644, 0.0109],
  [450, 0.1566, 0.0177],
  [460, 0.144, 0.0297],
  [465, 0.1355, 0.0399],
  [470, 0.1241, 0.0578],
  [475, 0.1096, 0.0868],
  [480, 0.0913, 0.1327],
  [485, 0.0687, 0.2007],
  [490, 0.0454, 0.295],
  [495, 0.0235, 0.4127],
  [500, 0.0082, 0.5384],
  [505, 0.0039, 0.6548],
  [510, 0.0139, 0.7502],
  [515, 0.0389, 0.812],
  [520, 0.0743, 0.8338],
  [525, 0.1142, 0.8262],
  [530, 0.1547, 0.8059],
  [535, 0.1929, 0.7816],
  [540, 0.2296, 0.7543],
  [545, 0.2658, 0.7243],
  [550, 0.3016, 0.6923],
  [555, 0.3373, 0.6589],
  [560, 0.3731, 0.6245],
  [565, 0.4087, 0.5896],
  [570, 0.4441, 0.5547],
  [575, 0.4788, 0.5202],
  [580, 0.5125, 0.4866],
  [585, 0.5448, 0.4544],
  [590, 0.5752, 0.4242],
  [595, 0.6029, 0.3965],
  [600, 0.627, 0.3725],
  [605, 0.6482, 0.3514],
  [610, 0.6658, 0.334],
  [620, 0.6915, 0.3083],
  [630, 0.7079, 0.292],
  [640, 0.719, 0.2809],
  [660, 0.73, 0.27],
  [700, 0.7347, 0.2653],
];
const LOCUS_UV = LOCUS.map(([, x, y]) => xyToUv([x, y]));
export const EDGE = (() => {
  const P = LOCUS_UV,
    out = [],
    tj = (t, a, b) => t + Math.max(1e-9, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
  const lerp = (a, b, ta, tb, t) => [0, 1].map((i) => ((tb - t) * a[i] + (t - ta) * b[i]) / (tb - ta));
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)],
      p1 = P[i],
      p2 = P[i + 1],
      p3 = P[Math.min(P.length - 1, i + 2)];
    const t0 = 0,
      t1 = tj(t0, p0, p1),
      t2 = tj(t1, p1, p2),
      t3 = tj(t2, p2, p3);
    for (let k = 0; k < 12; k++) {
      const t = t1 + ((t2 - t1) * k) / 12;
      const a1 = lerp(p0, p1, t0, t1, t),
        a2 = lerp(p1, p2, t1, t2, t),
        a3 = lerp(p2, p3, t2, t3, t);
      out.push(lerp(lerp(a1, a2, t0, t2, t), lerp(a2, a3, t1, t3, t), t1, t2, t));
    }
  }
  out.push(P[P.length - 1]);
  return out;
})();
export const inEdge = (pt) => {
  let c = false;
  for (let i = 0, j = EDGE.length - 1; i < EDGE.length; j = i++) {
    const [xi, yi] = EDGE[i],
      [xj, yj] = EDGE[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
export const SRGB = [
  [0.64, 0.33],
  [0.3, 0.6],
  [0.15, 0.06],
];
export const D65 = xyToUv([0.3127, 0.329]);
// The line warm and cool whites lie on (Planckian locus, Kim et al.), over the white's range.
export const planck = (T) => {
  const x =
    T <= 4000
      ? -0.2661239e9 / T ** 3 - 0.2343589e6 / T ** 2 + 0.8776956e3 / T + 0.17991
      : -3.0258469e9 / T ** 3 + 2.1070379e6 / T ** 2 + 0.2226347e3 / T + 0.24039;
  const y =
    T <= 2222
      ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
      : T <= 4000
        ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  return xyToUv([x, y]);
};
