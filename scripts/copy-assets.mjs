// Кладёт библиотеки распознавания в public/vendor, чтобы ничего не грузилось с чужих серверов.
import { cpSync, mkdirSync } from 'node:fs';
const out = 'public/vendor';
mkdirSync(out, { recursive: true });
for (const [from, to] of [
  ['tesseract.js/dist/worker.min.js', 'ocr-worker.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'ocr-core.js'],
  ['@tesseract.js-data/rus/4.0.0_best_int/rus.traineddata.gz', 'rus.traineddata.gz'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
  ['zxing-wasm/dist/full/zxing_full.wasm', 'zxing_full.wasm'],
]) cpSync(`node_modules/${from}`, `${out}/${to}`);
