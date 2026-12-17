/**
 * Client 半入口。
 *
 * 两件事：
 *   1. 把一张样式表注入 <head>（`data-plugin` 标记 + ctx.effect 清理），
 *      在 hero 阶段把输入区下沉到底部并改成毛玻璃 —— 全部规则都限定在
 *      [data-content-phase="hero"] 内，聊天进行中的 active 阶段完全不受影响。
 *   2. 往 conversation.hero.brand.mark 单值槽位注册鲸鱼组件。
 *
 * 只用宿主公开的语义属性做选择器（data-content-phase / data-conversation-scroll /
 * data-composer-card / data-composer-seat），不依赖 CSS Modules 的哈希类名；
 * 不 import 任何 Harness Client 包，React 来自浏览器模块表。
 */
import { installEffortBridge } from './effort-bridge.js';
import { EffortRow } from './EffortDock.js';
import heroCss from './hero.css';
import shellCss from './shell.css';
import { HeroBrand } from './HeroBrand.js';

/** 本插件注入的样式表标识；同时用于模块卸载/重复挂载时的清理。 */
const STYLE_ID = 'dsh-ocean-wave-theme';

/** 品牌标记槽位。 */
const BRAND_SLOT = 'conversation.hero.brand.mark';

/** 输入卡上方的整宽条目槽位（宿主原生的一行，不是浮层）。 */
const COMPOSER_DOCK_SLOT = 'conversation.input.dock';

/** cordis Client 服务依赖：槽位注册表。 */
export const inject = ['slots'];

interface SlotsLike {
  inject: (key: string, callback: () => unknown) => unknown;
  register: (options: { name: string }, component: unknown) => unknown;
}

interface ClientContextLike {
  slots?: SlotsLike;
  effect?: (execute: () => () => void) => unknown;
  get?: (name: string) => unknown;
}

/**
 * 把样式表挂到 <head>（幂等：先清掉同名的旧标签，再挂新的）。
 * @returns 卸载函数。
 */
function mountStyle(): () => void {
  const selector = `style[data-plugin="${STYLE_ID}"]`;
  for (const stale of Array.from(document.querySelectorAll(selector))) stale.remove();

  const tag = document.createElement('style');
  tag.setAttribute('data-plugin', STYLE_ID);
  tag.textContent = `${heroCss}\n${shellCss}`;
  document.head.append(tag);

  return () => {
    tag.remove();
  };
}

/**
 * 插件入口。
 * @param ctx - Client 根上下文。
 */
export function apply(ctx: ClientContextLike): void {
  const slots = ctx.slots;
  if (slots === undefined) return;

  // 让滑块能读写宿主的模型选择服务（推理强度）。
  installEffortBridge(ctx);

  // 先登记清理，再挂样式：即使下面的槽位注册同步抛错，样式也会随 fiber 卸载移除。
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => mountStyle());
  } else {
    mountStyle();
  }

  // `inject` 的回调在槽位声明的生命周期内运行，回调返回的注册器由渲染层负责回收。
  slots.inject(BRAND_SLOT, () =>
    slots.register({ name: BRAND_SLOT }, HeroBrand as unknown as (props: never) => unknown),
  );

  // 强度滑块：注册成宿主 composer 里的一整行（工作区行与输入卡之间）。
  slots.inject(COMPOSER_DOCK_SLOT, () =>
    slots.register(
      { name: COMPOSER_DOCK_SLOT, id: 'ocean-wave-effort', order: 0 },
      EffortRow as unknown as (props: never) => unknown,
    ),
  );
}
