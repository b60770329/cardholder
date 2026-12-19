import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Запрещает странице обращаться куда-либо, кроме собственного адреса.
const CSP = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:", "connect-src 'self' data: blob:", "worker-src 'self'",
  "manifest-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const csp: Plugin = {
  name: 'csp', apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend',
  }],
};

// base './' — приложение работает из любой папки хостинга.
export default defineConfig({ base: './', plugins: [react(), csp], build: { target: 'es2022' }, test: { testTimeout: 60_000 } });
