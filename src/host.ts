/**
 * @hcw312/dsh-ocean-wave-theme 的 Host 半（编译到 lib/index.js）。
 *
 * 本插件只改变「人看到什么」：欢迎界面的海面/鲸鱼/涟漪、全场景的深海主题、
 * 以及推理强度滑块。因此 Host 半刻意保持空实现 —— 不注册工具、不改系统提示、
 * 不读会话数据、不发起任何网络请求。全部实现都在 Client 半（lib/client.js）。
 *
 * 卸载即恢复：包被禁用/移除后，Client 半的样式表与槽位注册会随模块销毁一起消失。
 */
export function apply(): void {}
