import { prepareZXingModule, readBarcodes, writeBarcode, type WriterOptions } from 'zxing-wasm/full';
import type { Code } from './types';

export const configure = (overrides: Record<string, unknown>) => prepareZXingModule({ overrides });
if (typeof document !== 'undefined') configure({ locateFile: () => new URL('vendor/zxing_full.wasm', document.baseURI).href });

export const FORMATS: Record<string, string> = {
  EAN13: 'EAN-13', EAN8: 'EAN-8', UPCA: 'UPC-A', UPCE: 'UPC-E', Code128: 'Code 128', Code39: 'Code 39', Code93: 'Code 93',
  ITF: 'ITF', Codabar: 'Codabar', QRCode: 'QR-код', DataMatrix: 'Data Matrix', PDF417: 'PDF417', AztecCode: 'Aztec',
};
export const isSquare = (format: string) => ['QRCode', 'DataMatrix', 'AztecCode'].includes(format);

function normalize(format: string): string | null {
  if (FORMATS[format]) return format;
  if (format === 'ISBN') return 'EAN13';
  if (format === 'Aztec') return 'AztecCode';
  if (format.includes('QR')) return 'QRCode';
  return ['Code39', 'ITF', 'PDF417'].find((f) => format.includes(f)) ?? null;
}

export async function findCode(image: Blob | ImageData): Promise<Code | null> {
  const found: Code[] = [];
  for (const r of await readBarcodes(image, { tryHarder: true, maxNumberOfSymbols: 4 })) {
    const format = normalize(r.format);
    if (r.isValid && r.text && format) found.push({ text: r.text, format });
  }
  // На картах магазинов номер обычно в линейном коде, а QR рядом ведёт на сайт или рекламу.
  return found.find((c) => !isSquare(c.format)) ?? found[0] ?? null;
}

export async function drawCode(code: Code): Promise<string> {
  const fail = () => new Error(`Номер не подходит для формата ${FORMATS[code.format] ?? code.format}`);
  const r = await writeBarcode(code.text, { format: code.format as WriterOptions['format'], scale: 4 }).catch(() => { throw fail(); });
  if (r.error || !r.svg) throw fail();
  return r.svg;
}

export function guessFormat(text: string): string {
  const t = text.trim();
  if (/^(\d{13}|\d{8})$/.test(t)) {
    const d = [...t].map(Number), check = d.pop()!;
    const sum = d.reverse().reduce((s, n, i) => s + n * (i % 2 ? 1 : 3), 0);
    if ((10 - (sum % 10)) % 10 === check) return t.length === 13 ? 'EAN13' : 'EAN8';
  }
  return /^[\x20-\x7e]{1,40}$/.test(t) ? 'Code128' : 'QRCode';
}
