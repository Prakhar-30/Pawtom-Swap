// Shared geometry for the Pawtom art set. Every path here is authored, not traced: the cat is built from one
// left-half Bézier outline that is mirrored, so the figure is exactly symmetric about its vertical axis. That
// axis is the seam of the superposition (left: measured, right: still a probability).

type Pt = readonly [number, number];
type Seg = readonly [Pt, Pt, Pt]; // cubic: control 1, control 2, end

const f = (n: number) => +n.toFixed(2);
const p = ([x, y]: Pt) => `${f(x)} ${f(y)}`;

/** Build a closed, mirror-symmetric outline from its left half (top centre → bottom centre). */
export function mirrored(start: Pt, left: readonly Seg[], axis: number): string {
  const m = ([x, y]: Pt): Pt => [2 * axis - x, y];
  let d = `M${p(start)}`;
  for (const [c1, c2, e] of left) d += `C${p(c1)} ${p(c2)} ${p(e)}`;
  const ends = [start, ...left.map((s) => s[2])];
  for (let i = left.length - 1; i >= 0; i--) {
    const [c1, c2] = left[i];
    d += `C${p(m(c2))} ${p(m(c1))} ${p(m(ends[i]))}`;
  }
  return d + "Z";
}

/* ---------------------------------------------------------------- figure (sitting cat, 240 × 240 canvas) */

export const FIG_AXIS = 120;

const FIG_START: Pt = [120, 49];
const FIG_LEFT: Seg[] = [
  [[112, 49], [105.5, 50.2], [99.5, 52.6]], // crown
  [[95.5, 44.5], [91, 35.5], [87.2, 28.6]], // ear, inner edge
  [[85.4, 25.4], [81.6, 25.6], [81.2, 29.4]], // ear tip
  [[79.6, 40.5], [77.6, 51.5], [77.2, 62]], // ear, outer edge
  [[71, 70], [68.6, 81.5], [70.4, 91.5]], // temple → cheek
  [[71.6, 98.5], [74.6, 104.2], [79.4, 108]], // cheek ruff
  [[83.4, 111.4], [88, 114], [92.6, 116.2]], // jaw → neck
  [[85.6, 124.5], [80.4, 135.5], [77.6, 149.5]], // shoulder
  [[73.8, 166], [67.2, 180.5], [68, 196.5]], // flank → haunch
  [[68.4, 206.5], [72.6, 213.2], [80.4, 215]], // haunch base
  [[95, 216.8], [108, 217], [120, 217]], // floor
];

/** The sitting cat's body and head, symmetric. */
export const FIG_BODY = mirrored(FIG_START, FIG_LEFT, FIG_AXIS);

/** Tail: a thick centreline curling up the right side into a question-mark hook (it is undecided too). */
export const FIG_TAIL = "M160 209C184 214 205 204 206 181C207 162 191 154 192 138C192.6 129 199 124 206 125";
export const FIG_TAIL_W = 10.5;

/** Front-leg contours, left side (mirror for the right). */
export const FIG_LEG_L = "M101 146C98.5 166 98 190 100.5 214";
export const FIG_LEG_R = "M139 146C141.5 166 142 190 139.5 214";
/** Hind-thigh contour, left / right. */
export const FIG_THIGH_L = "M75.5 166C86 172 92 184 93 199";
export const FIG_THIGH_R = "M164.5 166C154 172 148 184 147 199";
/** Toe notches. */
export const FIG_TOES_L = "M108 208.5V215M93 208.5V215";
export const FIG_TOES_R = "M132 208.5V215M147 208.5V215";
/** Inner-ear planes (shading). */
export const FIG_EAR_IN_L = "M86.6 34.5C89 39.5 92.4 46.5 95 52.5C91 54 86.4 56.4 82.6 59C83 50.5 84.4 41.5 86.6 34.5Z";
export const FIG_EAR_IN_R = "M153.4 34.5C151 39.5 147.6 46.5 145 52.5C149 54 153.6 56.4 157.4 59C157 50.5 155.6 41.5 153.4 34.5Z";
/** Chest bib (lighter plane). */
export const FIG_BIB =
  "M120 112C110 112 101 116 96 122C100 135 108 146 120 152C132 146 140 135 144 122C139 116 130 112 120 112Z";

/** Eyes: open (almond) at left, closed (lid arc) at right. Centres. */
export const FIG_EYE_L: Pt = [101.5, 82];
export const FIG_EYE_R: Pt = [138.5, 82];
export function almond([cx, cy]: Pt, w: number, h: number, tilt = 0): string {
  // A lemon-shaped eye, outer corner lifted by `tilt`.
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  return `M${f(x0)} ${f(cy + tilt)}C${f(cx - w * 0.22)} ${f(cy - h * 0.75)} ${f(cx + w * 0.22)} ${f(cy - h * 0.75)} ${f(x1)} ${f(cy - tilt)}C${f(cx + w * 0.22)} ${f(cy + h * 0.75)} ${f(cx - w * 0.22)} ${f(cy + h * 0.75)} ${f(x0)} ${f(cy + tilt)}Z`;
}
export function lid([cx, cy]: Pt, w: number): string {
  return `M${f(cx - w / 2)} ${f(cy - 1)}C${f(cx - w / 4)} ${f(cy + 4.6)} ${f(cx + w / 4)} ${f(cy + 4.6)} ${f(cx + w / 2)} ${f(cy - 1)}`;
}
export const FIG_NOSE = "M114.6 95.2C116.5 94.4 123.5 94.4 125.4 95.2C125.8 95.6 121.6 100.6 120 100.6C118.4 100.6 114.2 95.6 114.6 95.2Z";
export const FIG_MOUTH = "M120 100.6C120 104 117.6 106 114.6 105.4M120 100.6C120 104 122.4 106 125.4 105.4";
export const FIG_WHISKERS_L = "M84 98.5L56 94M84 103L57 105.5";
export const FIG_WHISKERS_R = "M156 98.5L184 94M156 103L183 105.5";

/* ---------------------------------------------------------------- mark (head only, 32 × 32 canvas) */

export const MARK_AXIS = 16;
const MARK_START: Pt = [16, 8.6];
const MARK_LEFT: Seg[] = [
  [[13.6, 8.6], [11.6, 9], [10, 9.7]], // crown
  [[8.8, 7.6], [7.3, 5], [6.2, 3.2]], // ear inner
  [[5.6, 2.3], [4.4, 2.3], [4.2, 3.4]], // ear tip
  [[3.7, 6.8], [3.4, 10], [3.4, 12.4]], // ear outer
  [[2.2, 14.6], [1.8, 17.4], [2.4, 19.8]], // temple/cheek
  [[3.3, 23.6], [6.2, 26.6], [10, 27.9]], // cheek → jaw
  [[12, 28.6], [14, 28.8], [16, 28.8]], // chin
];
/** The head mark: the cat at 24 px is two ears and a face, which reads before anything else does. */
export const MARK_HEAD = mirrored(MARK_START, MARK_LEFT, MARK_AXIS);
export const MARK_EYE_L: Pt = [10.4, 18.2];
export const MARK_EYE_R: Pt = [21.6, 18.2];

/* ---------------------------------------------------------------- curled cat (asleep, for the empty state) */

/** A gaussian, sampled to a polyline-smooth path between x0 and x1 (canvas units). */
export function gaussPath(
  cx: number,
  base: number,
  amp: number,
  sigma: number,
  x0: number,
  x1: number,
  n = 96,
): string {
  let d = "";
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    const y = base - amp * Math.exp(-((x - cx) ** 2) / (2 * sigma * sigma));
    d += `${i ? "L" : "M"}${f(x)} ${f(y)}`;
  }
  return d;
}

/* ---------------------------------------------------------------- helpers for computed art */

/** Smooth path through points (Catmull-Rom → cubic Bézier). */
export function smooth(pts: readonly Pt[], tension = 1): string {
  if (pts.length < 2) return "";
  let d = `M${p(pts[0])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1: Pt = [p1[0] + ((p2[0] - p0[0]) / 6) * tension, p1[1] + ((p2[1] - p0[1]) / 6) * tension];
    const c2: Pt = [p2[0] - ((p3[0] - p1[0]) / 6) * tension, p2[1] - ((p3[1] - p1[1]) / 6) * tension];
    d += `C${p(c1)} ${p(c2)} ${p(p2)}`;
  }
  return d;
}

/** Deterministic PRNG (mulberry32) so computed art is identical on server and client. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Standard normal from a uniform source (Box–Muller). */
export function normal(u: () => number) {
  return Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
