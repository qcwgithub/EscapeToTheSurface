import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';

const result = await build({
  configFile: false,
  publicDir: false,
  build: {
    write: false,
    assetsInlineLimit: 1_000_000,
    modulePreload: false,
    rollupOptions: {
      input: resolve('src/spatial-demo.ts'),
      output: { format: 'iife', inlineDynamicImports: true }
    }
  }
});

if (Array.isArray(result) || result.output.length !== 1 || result.output[0].type !== 'chunk') {
  throw new Error('Standalone build must produce exactly one JavaScript chunk and no external assets.');
}
const html = await readFile('spatial-demo.html', 'utf8');
const htmlTag = '<html lang="zh-CN">';
const moduleTag = '<script type="module" src="./src/spatial-demo.ts"></script>';
if (!html.includes(htmlTag) || !html.includes(moduleTag)) {
  throw new Error('Standalone build could not find the expected HTML or script tag.');
}
const script = result.output[0].code.replace(/<\/script/gi, '<\\/script');
const standalone = html
  .replace(htmlTag, '<html lang="zh-CN" data-standalone>')
  .replace(moduleTag, () => `<script>\n${script}\n</script>`);
await mkdir('dist', { recursive: true });
await writeFile('dist/spatial-demo-standalone.html', standalone);
console.log('Created dist/spatial-demo-standalone.html');
