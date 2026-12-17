/**
 * 构建脚本：产出两个发布产物。
 *
 *   1. lib/index.js  —— Host 半（ESM，Node 侧）。只是空实现，但走编译可以保证
 *                       package.json 的 main/exports 永远指向「构建产物」而不是源码。
 *   2. lib/client.js —— Client 半（浏览器侧）。必须包成惰性 CJS 工厂：
 *
 *        window.__ModuleLoader__.load({ id, factory(require) { ... } });
 *
 *      TSX 与 CSS 一起打进这一个文件（CSS 用 esbuild 的 text loader 内联成字符串，
 *      DSH 的 client 入口只识别单个 JS 文件），运行期由 client 入口用
 *      <style data-plugin> 注入。
 *
 * esbuild 的解析顺序：
 *   1. 环境变量 DSH_ESBUILD 指向的路径；
 *   2. 本包 node_modules 里的 esbuild（npm install 之后）；
 *   3. 同工作区兄弟包 dsh-token-glass-panel 的 node_modules（本机开发兜底）。
 *
 * 用法：node scripts/build.mjs
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

/** 找到可用的 esbuild 模块。 */
async function loadEsbuild() {
  const candidates = [
    process.env.DSH_ESBUILD,
    'esbuild',
    resolve(root, '../dsh-token-glass-panel/node_modules/esbuild'),
  ].filter(Boolean);

  const errors = [];
  for (const candidate of candidates) {
    try {
      const specifier = candidate.includes('/') || candidate.includes('\\')
        ? pathToFileURL(resolve(candidate, 'lib/main.js')).href
        : candidate;
      const mod = await import(specifier);
      return mod.build === undefined ? mod.default.build : mod.build;
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }

  throw new Error(`找不到 esbuild，构建中止：\n  ${errors.join('\n  ')}`);
}

const build = await loadEsbuild();
await mkdir(resolve(root, 'lib'), { recursive: true });

// ── Host 半 ────────────────────────────────────────────────────────────────
await build({
  absWorkingDir: root,
  entryPoints: ['src/host.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  sourcemap: false,
  logLevel: 'warning',
  external: ['@deepseek-ai/*'],
});
const hostSource = await readFile(resolve(root, 'lib/index.js'), 'utf8');
// esbuild 会把命名导出折叠成 `export { apply };`，两种形式都接受。
if (!/export\s*(function\s+apply|\{[^}]*\bapply\b)/.test(hostSource)) {
  throw new Error('Host 产物里找不到 apply 导出');
}

// ── Client 半 ──────────────────────────────────────────────────────────────
const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/client/index.tsx'],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome110', 'safari16', 'firefox115'],
  jsx: 'automatic',
  sourcemap: false,
  logLevel: 'warning',
  loader: { '.css': 'text' },
  // 浏览器模块表提供 React；其余全部打进本产物。
  external: ['react', 'react-dom', 'react/jsx-runtime', 'react-dom/client'],
});

const body = result.outputFiles?.[0]?.text;
if (typeof body !== 'string') {
  throw new Error('esbuild 没有产出 Client bundle');
}

const wrapped = `window.__ModuleLoader__.load({
  id: ${JSON.stringify(pkg.name)},
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    (function (module, exports, require) {
${body}
    }).call(undefined, module, exports, require);
    return module.exports;
  },
});
`;

await writeFile(resolve(root, 'lib/client.js'), wrapped, 'utf8');
console.log(`built lib/index.js (${hostSource.length} bytes)`);
console.log(`built lib/client.js (${wrapped.length} bytes)`);
