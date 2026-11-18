// Marching squares over a sampled scalar field: the geometry engine behind the survey map and the Pawtom glyph.
// Returns, per level, an SVG path of line segments with linearly interpolated crossings.

export type Field = { nx: number; ny: number; values: Float64Array };

export function sampleField(
  nx: number,
  ny: number,
  f: (gx: number, gy: number) => number, // gx, gy in [0, 1]
): Field {
  const values = new Float64Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) values[j * (nx + 1) + i] = f(i / nx, j / ny);
  }
  return { nx, ny, values };
}

/** Contour path for one level, scaled to a width × height box. */
export function contourPath(field: Field, level: number, width: number, height: number): string {
  const { nx, ny, values } = field;
  const sx = width / nx;
  const sy = height / ny;
  const v = (i: number, j: number) => values[j * (nx + 1) + i];
  const parts: string[] = [];
  const lerp = (a: number, b: number) => (level - a) / (b - a);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = v(i, j);
      const b = v(i + 1, j);
      const c = v(i + 1, j + 1);
      const d = v(i, j + 1);
      const idx = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
      if (idx === 0 || idx === 15) continue;
      // Edge crossing points: top (a-b), right (b-c), bottom (d-c), left (a-d).
      const top = () => [(i + lerp(a, b)) * sx, j * sy];
      const right = () => [(i + 1) * sx, (j + lerp(b, c)) * sy];
      const bottom = () => [(i + lerp(d, c)) * sx, (j + 1) * sy];
      const left = () => [i * sx, (j + lerp(a, d)) * sy];
      const seg = (p: number[], q: number[]) =>
        parts.push(`M${p[0].toFixed(1)} ${p[1].toFixed(1)}L${q[0].toFixed(1)} ${q[1].toFixed(1)}`);
      switch (idx) {
        case 1: case 14: seg(left(), bottom()); break;
        case 2: case 13: seg(bottom(), right()); break;
        case 3: case 12: seg(left(), right()); break;
        case 4: case 11: seg(top(), right()); break;
        case 6: case 9: seg(top(), bottom()); break;
        case 7: case 8: seg(left(), top()); break;
        case 5: seg(left(), top()); seg(bottom(), right()); break;
        case 10: seg(top(), right()); seg(left(), bottom()); break;
      }
    }
  }
  return parts.join("");
}

/** Chain a level's segments into closed loops: a fillable path (use fill-rule evenodd). */
export function contourLoops(field: Field, level: number, width: number, height: number): string {
  const segs = contourPath(field, level, width, height)
    .split("M")
    .filter(Boolean)
    .map((s) => s.split("L").map((p) => p.trim()));
  const byStart = new Map<string, number[]>();
  segs.forEach(([a], i) => {
    const list = byStart.get(a) ?? [];
    list.push(i);
    byStart.set(a, list);
  });
  const used = new Uint8Array(segs.length);
  const loops: string[] = [];
  // Segments are emitted with a consistent orientation per marching-squares case, but not globally: match either end.
  const byEnd = new Map<string, number[]>();
  segs.forEach(([, b], i) => {
    const list = byEnd.get(b) ?? [];
    list.push(i);
    byEnd.set(b, list);
  });
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const pts = [segs[s][0], segs[s][1]];
    for (let guard = 0; guard < segs.length; guard++) {
      const tail = pts[pts.length - 1];
      const next =
        (byStart.get(tail) ?? []).find((i) => !used[i]) ?? (byEnd.get(tail) ?? []).find((i) => !used[i]);
      if (next === undefined) break;
      used[next] = 1;
      const [a, b] = segs[next];
      pts.push(a === tail ? b : a);
    }
    if (pts.length > 3) loops.push(`M${pts.map((p) => p.replace(" ", ",")).join("L")}Z`);
  }
  return loops.join("");
}

/** A sum of anisotropic Gaussian blobs: the Pawtom glyph and the cat are built from these. */
export type Blob = { x: number; y: number; sx: number; sy: number; a?: number; rot?: number };

export function blobField(blobs: Blob[], spread = 1) {
  return (gx: number, gy: number) => {
    let s = 0;
    for (const b of blobs) {
      const c = Math.cos(b.rot ?? 0);
      const n = Math.sin(b.rot ?? 0);
      const dx = gx - b.x;
      const dy = gy - b.y;
      const rx = (dx * c + dy * n) / (b.sx * spread);
      const ry = (-dx * n + dy * c) / (b.sy * spread);
      s += (b.a ?? 1) * Math.exp(-0.5 * (rx * rx + ry * ry));
    }
    return s;
  };
}
