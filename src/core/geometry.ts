export interface Pt { x: number; y: number }
/** Порядок углов: левый верхний, правый верхний, правый нижний, левый нижний. */
export type Quad = [Pt, Pt, Pt, Pt];
export interface Pixels { data: Uint8ClampedArray; width: number; height: number }

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** Выпуклый четырёхугольник с правильным порядком углов. */
export function isValidQuad(q: Quad): boolean {
  return q.every((b, i) => {
    const a = q[(i + 3) % 4], c = q[(i + 1) % 4];
    return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) > 1;
  });
}

export function outputSize(q: Quad, max: number): { width: number; height: number } {
  const w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h = Math.max(dist(q[0], q[3]), dist(q[1], q[2]));
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
}

/** Отображение единичного квадрата в четырёхугольник (Heckbert). */
export function projector(q: Quad): (u: number, v: number) => Pt {
  const [a, b, c, d] = q;
  const sx = a.x - b.x + c.x - d.x, sy = a.y - b.y + c.y - d.y;
  const dx1 = b.x - c.x, dx2 = d.x - c.x, dy1 = b.y - c.y, dy2 = d.y - c.y;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const m = [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x, b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y];
  return (u, v) => {
    const w = g * u + h * v + 1;
    return { x: (m[0] * u + m[1] * v + m[2]) / w, y: (m[3] * u + m[4] * v + m[5]) / w };
  };
}

export function warp(src: Pixels, q: Quad, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * height * 4);
  const at = projector(q);
  const { data, width: W, height: H } = src;
  for (let y = 0, o = 0; y < height; y++) {
    for (let x = 0; x < width; x++, o += 4) {
      const p = at((x + 0.5) / width, (y + 0.5) / height);
      const fx = Math.min(W - 1, Math.max(0, p.x - 0.5)), fy = Math.min(H - 1, Math.max(0, p.y - 0.5));
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const i = (y0 * W + x0) * 4, r = x0 < W - 1 ? 4 : 0, dn = y0 < H - 1 ? W * 4 : 0;
      for (let c = 0; c < 3; c++) {
        const top = data[i + c] * (1 - tx) + data[i + r + c] * tx;
        const bot = data[i + dn + c] * (1 - tx) + data[i + dn + r + c] * tx;
        out[o + c] = top * (1 - ty) + bot * ty;
      }
      out[o + 3] = 255;
    }
  }
  return out;
}
