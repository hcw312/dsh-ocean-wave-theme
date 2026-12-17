/**
 * 鲸鱼周围的涟漪（canvas 2D，纯 2D 正圆）。
 *
 * 设计口径（按用户要求定死）：
 *   1. **绝对正圆**：不使用任何透视 / 倾斜 / 椭圆压缩 / 角向形变，
 *      屏幕上就是一圈圈平铺的二维圆环；
 *   2. **严格同心**：圆心 = 鲸鱼路径的**面积形心**（不是包围盒中心，
 *      包围盒中心会偏右），由 `whale-centroid.ts` 解析路径算出；
 *   3. **加粗**：环体线宽 9px → 2.5px（出生最粗，消散时变细），有体积感；
 *   4. 真实感只靠四件事，不靠扭曲形状：
 *      - 透明度随扩散衰减；
 *      - 线宽动态（波峰粗 → 消散细）；
 *      - 多圈错峰（4 圈，时间差出发）；
 *      - 波峰高光：环体内侧一条白色亮边 + 外侧一圈柔光晕。
 *
 * 实现上因为是正圆，直接用 `ctx.arc()` 画整圈（比采样 72 点便宜一个量级）。
 * 性能：一块小画布（鲸鱼宽度 2.4 倍见方），每帧 4 圈 × 3 笔，页面不可见即停。
 */

const TAU = Math.PI * 2;
/** 同时存在的环数。 */
const RING_COUNT = 4;
/** 一圈从出生到消散的时长（秒）。放慢到接近 5.6s，波纹舒缓不着急。 */
const RING_LIFE = 5.6;
/** 出生时的线宽（px）。 */
const WIDTH_BORN = 9;
/** 消散时的线宽（px）。 */
const WIDTH_DIE = 2.5;

/** 涟漪层控制器。 */
export interface RippleField {
  /** 0.2–2.4 的速度倍率。 */
  setSpeed(speed: number): void;
  /** 销毁：断开 observer、停掉循环。 */
  destroy(): void;
}

/** 调色板（全部来自 CSS 变量，便于按主题调）。 */
interface RipplePalette {
  /** 环体主色。 */
  ring: string;
  /** 波峰白色高光边。 */
  edge: string;
  /** 环外侧的柔光晕。 */
  halo: string;
  /** 环外侧的暗影（让环"嵌进"水里）。 */
  shadow: string;
}

const FALLBACK_PALETTE: RipplePalette = {
  ring: 'rgba(147, 197, 253, 0.75)',
  edge: 'rgba(255, 255, 255, 0.95)',
  halo: 'rgba(219, 234, 254, 0.55)',
  shadow: 'rgba(37, 99, 235, 0.35)',
};

/** 读画布元素上的 CSS 变量。 */
function readPalette(el: HTMLElement): RipplePalette {
  const style = getComputedStyle(el);
  const read = (name: string, fallback: string): string => {
    const value = style.getPropertyValue(name).trim();
    return value === '' ? fallback : value;
  };
  return {
    ring: read('--ripple-body', FALLBACK_PALETTE.ring),
    edge: read('--ripple-highlight', FALLBACK_PALETTE.edge),
    halo: read('--ripple-crest', FALLBACK_PALETTE.halo),
    shadow: read('--ripple-deep', FALLBACK_PALETTE.shadow),
  };
}

/**
 * 把一块画布变成同心涟漪。
 * @param canvas - 方画布，中心即鲸鱼形心。
 * @param options - 初始速度与降低动效偏好。
 * @returns 控制器。
 */
export function mountRipples(
  canvas: HTMLCanvasElement,
  options: { speed?: number; reducedMotion?: boolean } = {},
): RippleField {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (ctx === null) return { setSpeed() {}, destroy() {} };

  let speed = options.speed ?? 1;
  let palette = FALLBACK_PALETTE;
  let size = 1;
  let frame = 0;
  let running = false;
  let destroyed = false;
  let origin = 0;
  let last = 0;

  const resize = (): void => {
    const rect = canvas.getBoundingClientRect();
    size = Math.max(1, Math.round(Math.min(rect.width, rect.height)));
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const ratio = Math.min(dpr, 1.5);
    canvas.width = Math.max(1, Math.round(size * ratio));
    canvas.height = Math.max(1, Math.round(size * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };

  /** 线性插值。 */
  const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

  /**
   * 画一圈。
   * @param radius - 当前半径（px，画布坐标）。
   * @param t - 生命周期进度 0→1。
   */
  const strokeRing = (radius: number, t: number): void => {
    const cx = size / 2;
    const cy = size / 2;
    const fade = Math.max(0, 1 - t);
    // 线宽：出生最粗，消散时变细（"波峰粗一点、消散时变细"）
    const width = mix(WIDTH_BORN, WIDTH_DIE, t ** 0.8);
    const bodyAlpha = 0.6 * fade ** 1.15;
    const edgeAlpha = 0.92 * fade ** 1.9;

    // 1) 外侧柔光晕：让环有"发光"的水面质感（低成本替代 shadowBlur）
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.strokeStyle = palette.halo;
    ctx.globalAlpha = bodyAlpha * 0.22;
    ctx.lineWidth = width * 2.7;
    ctx.stroke();

    // 2) 环体
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.strokeStyle = palette.ring;
    ctx.globalAlpha = bodyAlpha;
    ctx.lineWidth = width;
    ctx.stroke();

    // 3) 内缘白色高光：波峰反光，带一点厚度
    ctx.beginPath();
    ctx.arc(cx, cy, Math.max(0.5, radius - width * 0.32), 0, TAU);
    ctx.strokeStyle = palette.edge;
    ctx.globalAlpha = edgeAlpha;
    ctx.lineWidth = Math.max(1.4, width * 0.42);
    ctx.stroke();

    // 4) 外缘暗影：把环压进水面，避免"贴纸"感
    ctx.beginPath();
    ctx.arc(cx, cy, radius + width * 0.42, 0, TAU);
    ctx.strokeStyle = palette.shadow;
    ctx.globalAlpha = bodyAlpha * 0.3;
    ctx.lineWidth = Math.max(1.2, width * 0.5);
    ctx.stroke();

    ctx.globalAlpha = 1;
  };

  const draw = (now: number): void => {
    if (!running || destroyed) return;
    frame = requestAnimationFrame(draw);
    if (last === 0) last = now;
    last = now;

    const t = (now - origin) / 1000;
    // 涟漪对浪速做"半联动"：滑块仍然影响波纹快慢，但幅度更收敛，
    // 避免高强度档位下波纹变成急促的脉冲（海面本身是全联动）。
    const pace = Math.max(0.35, 0.62 + 0.38 * speed);
    const maxRadius = size * 0.46;

    ctx.clearRect(0, 0, size, size);

    for (let i = 0; i < RING_COUNT; i += 1) {
      // 等间隔错峰：4 圈在时间轴上均匀错开 1/4 周期，半径匀速向外推。
      const progress = ((t * pace) / RING_LIFE + i / RING_COUNT) % 1;
      if (progress <= 0.002) continue;
      strokeRing(maxRadius * progress, progress);
    }
  };

  const start = (): void => {
    if (running || destroyed) return;
    running = true;
    last = 0;
    origin = performance.now();
    frame = requestAnimationFrame(draw);
  };

  const stop = (): void => {
    running = false;
    if (frame !== 0) cancelAnimationFrame(frame);
    frame = 0;
  };

  resize();
  palette = readPalette(canvas);

  const observer = new ResizeObserver(() => {
    resize();
  });
  observer.observe(canvas);

  const themeObserver = new MutationObserver(() => {
    palette = readPalette(canvas);
  });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });

  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') start();
    else stop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  if (options.reducedMotion === true) {
    // 降低动效：画一帧静态同心圆（三圈错开）。
    const maxRadius = size * 0.46;
    ctx.clearRect(0, 0, size, size);
    ctx.globalAlpha = 1;
    strokeRing(maxRadius * 0.45, 0.3);
    strokeRing(maxRadius * 0.68, 0.5);
    strokeRing(maxRadius * 0.88, 0.75);
  } else {
    start();
  }

  return {
    setSpeed(next: number): void {
      speed = Number.isFinite(next) ? Math.min(2.4, Math.max(0.2, next)) : 1;
    },
    destroy(): void {
      destroyed = true;
      stop();
      observer.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
