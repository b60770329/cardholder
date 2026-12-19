// Разовый запуск: рисует PNG-иконки из icon.svg через установленный Chrome.
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'chrome' });
const svg = readFileSync('public/icons/icon.svg', 'utf8');
for (const s of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: s, height: s } });
  await p.setContent(`<style>body{margin:0}svg{display:block;width:${s}px;height:${s}px}</style>${svg}`);
  await p.screenshot({ path: `public/icons/icon-${s}.png` });
}
await b.close();
