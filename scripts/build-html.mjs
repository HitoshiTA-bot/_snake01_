// 產生免安裝的單一檔案 excel-validator.html（React、SheetJS、新北市村里界資料全部內嵌）。
// 用法：npm run build:html
import { build } from 'esbuild';
import { writeFileSync } from 'node:fs';

const out = await build({
  entryPoints: ['src/validator-main.tsx'],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2019',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  outdir: 'out',
  write: false,
  legalComments: 'none',
});

const js = out.outputFiles.find((f) => f.path.endsWith('.js')).text.replace(/<\/script/gi, '<\\/script');
const css = out.outputFiles.find((f) => f.path.endsWith('.css'))?.text ?? '';

const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Excel 格式驗證器</title>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script>${js}</script>
</body>
</html>
`;
writeFileSync('excel-validator.html', html);
console.log(`excel-validator.html ${(html.length / 1024 / 1024).toFixed(2)} MB`);
