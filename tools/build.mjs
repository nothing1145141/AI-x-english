// 生产构建：把 app.js 及其静态依赖打成一个 ESM 包，压缩 CSS，生成 dist/index.html。
// 默认开发流程（node server.js）完全不受影响；只有 `node server.js --dist`
// 才会把 / 指向 public/dist/index.html，便于对比首屏请求数与体积。
//
// 注意：ebook.js 用 new URL('../vendor/', import.meta.url) 定位 pdf.js 等依赖。
// 产物放在 public/dist/app.bundle.js，与 public/js/ 同层，../vendor/ 依然成立。

import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DIST = path.join(PUBLIC, 'dist');

fs.mkdirSync(DIST, { recursive: true });

const jsResult = await build({
  entryPoints: [path.join(PUBLIC, 'js', 'app.js')],
  bundle: true,
  format: 'esm',            // 保留 import.meta.url，vendor 相对路径才能继续用
  target: ['es2020'],
  minify: true,
  sourcemap: true,
  legalComments: 'none',
  outfile: path.join(DIST, 'app.bundle.js'),
  metafile: true,
  logLevel: 'warning'
});

await build({
  entryPoints: [path.join(PUBLIC, 'css', 'styles.css')],
  bundle: true,
  minify: true,
  outfile: path.join(DIST, 'styles.min.css'),
  logLevel: 'warning'
});

// 只在产物 index 里替换入口与样式；源码 index.html 保持模块化加载
const indexHtml = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8')
  .replace('./css/styles.css', './dist/styles.min.css')
  .replace('./js/app.js', './dist/app.bundle.js');
fs.writeFileSync(path.join(DIST, 'index.html'), indexHtml);

const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const bundleSize = fs.statSync(path.join(DIST, 'app.bundle.js')).size;
const cssSize = fs.statSync(path.join(DIST, 'styles.min.css')).size;
const modules = Object.keys(jsResult.metafile.inputs || {})
  .filter((p) => p.startsWith('public/js/') || p.includes('/public/js/')).length;

console.log(`[build] dist/app.bundle.js  ${kb(bundleSize)}（含 ${modules} 个模块）`);
console.log(`[build] dist/styles.min.css ${kb(cssSize)}`);
console.log('[build] 用 `npm run start:dist` 以生产产物启动');
