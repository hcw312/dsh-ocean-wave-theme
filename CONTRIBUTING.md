# 贡献与二次开发

面向想改主题/换素材的开发者（不在 npm 主页展示）。

- 启动方式：`npm install` → `npm run build` → `npm pack`（`prepack` 会自动重新构建）；
- 产物：`lib/index.js`（Host 半，空实现）与 `lib/client.js`（Client 半，浏览器端单文件）；
- 想换配色/鲸鱼：改 `src/client/hero.css` 顶部变量与 `src/client/whale.ts` 里的路径即可；
- 想调海浪/涟漪手感：`src/client/sea.ts` 的 `LAYERS`、`src/client/ripples.ts` 的 `RING_*` / `WIDTH_*`，以及 `src/client/sea-speed.ts` 的 `SPEED_MIN` / `SPEED_MAX`。

