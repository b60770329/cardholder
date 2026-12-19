// Создаёт dist/sw.js со списком всех файлов сборки и их хешами.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/^dist\//, ''))
  .filter((f) => f !== 'sw.js' && !f.startsWith('_') && !f.startsWith('.'));
const manifest = files.map((f) => [f, createHash('sha256').update(readFileSync(`dist/${f}`)).digest('hex').slice(0, 16)]);
writeFileSync('dist/sw.js', readFileSync('scripts/sw.template.js', 'utf8').replace('__MANIFEST__', JSON.stringify(manifest)));
console.log(`sw.js: ${manifest.length} файлов`);
