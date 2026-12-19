import { outputSize, warp, type Quad } from './geometry';

const MAX_PHOTO = 2600, MAX_SCAN = 1800;

function canvasOf(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

const toJpeg = (c: HTMLCanvasElement) => new Promise<Blob>((ok, fail) =>
  c.toBlob((b) => (b ? ok(b) : fail(new Error('Не удалось сохранить изображение'))), 'image/jpeg', 0.88));

export async function loadCanvas(file: Blob, max = MAX_PHOTO): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Не удалось открыть изображение'); });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const [c, g] = canvasOf(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

export function rotate90(src: HTMLCanvasElement): HTMLCanvasElement {
  const [c, g] = canvasOf(src.height, src.width);
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(src, 0, 0);
  return c;
}

export async function cropQuad(src: HTMLCanvasElement, q: Quad): Promise<Blob> {
  const { width, height } = outputSize(q, MAX_SCAN);
  const pixels = src.getContext('2d')!.getImageData(0, 0, src.width, src.height);
  const [c, g] = canvasOf(width, height);
  g.putImageData(new ImageData(warp(pixels, q, width, height), width, height), 0, 0);
  return toJpeg(c);
}

export const makeThumb = async (scan: Blob) => (await loadCanvas(scan, 360)).toDataURL('image/jpeg', 0.75);
