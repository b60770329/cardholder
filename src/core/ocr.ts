import type { Worker } from 'tesseract.js';

let worker: Promise<Worker> | null = null;
let onProgress: (p: number) => void = () => {};

async function start(): Promise<Worker> {
  const { createWorker } = await import('tesseract.js');
  const vendor = new URL('vendor', document.baseURI).href;
  return createWorker(['rus', 'eng'], 1, {
    workerPath: `${vendor}/ocr-worker.js`, corePath: `${vendor}/ocr-core.js`, langPath: vendor,
    workerBlobURL: false, cacheMethod: 'none', gzip: true,
    logger: (m) => { if (m.status === 'recognizing text') onProgress(m.progress); },
  });
}

export async function recognize(image: Blob, progress: (p: number) => void = () => {}): Promise<string> {
  onProgress = progress;
  worker ??= start().catch((e) => { worker = null; throw e; });
  return (await (await worker).recognize(image)).data.text.trim();
}

/** Освобождает память и стирает из неё распознанный текст. */
export function stopOcr(): void {
  worker?.then((w) => w.terminate()).catch(() => {});
  worker = null;
}
