/**
 * 兼容垫片（不进入发布包）。
 *
 * 新安装由 package.json 的 `exports["."]` 直接解析到构建产物 `lib/index.js`；
 * 这个文件只为「已经按旧路径链接安装过的 profile」保留一个可解析的入口，
 * 避免升级瞬间找不到模块。真正的实现与注释见 `src/host.ts` / `lib/index.js`。
 */
export * from './lib/index.js';
