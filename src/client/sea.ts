/**
 * 深海渲染器（canvas 2D）。
 *
 * 为什么要从 CSS 换成 canvas：
 *   上一版把「3D 透视 + SVG 渐变 + mask + backdrop-filter」叠在一起，浏览器
 *   的合成器会退化成逐帧重新光栅化（尤其是大型 3D 变换层 + 动画遮罩），实机上
 *   直接掉到个位数帧率。canvas 把整块海面收进**一层**，成本可控、可度量、可降级：
 *     - 单层、无 mask、无 backdrop-filter、无 3D 变换，不存在合成器启发式；
 *     - 内部分辨率可自适应（帧时间超标就降采样，水本来就不需要 1:1 像素）；
 *     - 帧循环只在页面可见时跑，离开页面立刻停。
 *
 * 画质上反而更强：透视分层、随波流动的高光带、波峰细碎浪花，都是逐帧实时算的，
 * 而不是贴一张静态渐变。
 */

/** 一层波浪的几何与质感参数（比例都是相对画布尺寸的 0–1）。 */
interface LayerSpec {
  /** 波峰基准线（占画布高度的比例）。 */
  base: number;
  /** 振幅（占画布高度的比例）。 */
  amp: number;
  /** 波长（占画布宽度的比例）。 */
  wl: number;
  /** 相对速度：越近越快。 */
  speed: number;
  /** 高光强度。 */
  sheen: number;
  /** 浪花强度。 */
  foam: number;
}

/** 由远及近三层：远层高、平、淡、慢；近层低、深、亮、快。 */
const LAYERS: readonly LayerSpec[] = [
  { base: 0.3, amp: 0.013, wl: 0.78, speed: 0.45, sheen: 0.22, foam: 0.35 },
  { base: 0.5, amp: 0.024, wl: 1.08, speed: 0.8, sheen: 0.32, foam: 0.6 },
  { base: 0.76, amp: 0.042, wl: 1.6, speed: 1.28, sheen: 0.46, foam: 1 },
];

const TAU = Math.PI * 2;
/** 起始渲染缩放偏保守：水是柔和的，降采样肉眼看不出差别，但省掉约一半填充率。 */
const START_SCALE = 0.72;
const MIN_SCALE = 0.4;
const MAX_SCALE = 1.25;

/** 一层的调色板，全部来自 CSS 变量（便于按主题调色）。 */
interface LayerPalette {
  crest: string;
  body: string;
  deep: string;
}

interface Palette {
  horizon: string;
  foam: string;
  layers: LayerPalette[];
}

/** 从画布元素上读 CSS 变量得到调色板。 */
function readPalette(el: HTMLElement, fallback: Palette): Palette {
  const style = getComputedStyle(el);
  const read = (name: string, fb: string): string => {
    const value = style.getPropertyValue(name).trim();
    return value === '' ? fb : value;
  };
  return {
    horizon: read('--sea-horizon', fallback.horizon),
    foam: read('--sea-foam', fallback.foam),
    layers: LAYERS.map((_, i) => ({
      crest: read(`--sea-l${i}-crest`, fallback.layers[i]!.crest),
      body: read(`--sea-l${i}-body`, fallback.layers[i]!.body),
      deep: read(`--sea-l${i}-deep`, fallback.layers[i]!.deep),
    })),
  };
}

const FALLBACK_PALETTE: Palette = {
  horizon: 'rgba(147, 197, 253, 0.35)',
  foam: 'rgba(255, 255, 255, 0.9)',
  layers: [
    { crest: 'rgba(255,255,255,0.55)', body: 'rgba(219,234,254,0.5)', deep: 'rgba(191,219,254,0.45)' },
    { crest: 'rgba(255,255,255,0.4)', body: 'rgba(147,197,253,0.55)', deep: 'rgba(96,165,250,0.5)' },
    { crest: 'rgba(255,255,255,0.35)', body: 'rgba(96,165,250,0.6)', deep: 'rgba(37,99,235,0.55)' },
  ],
};

/** 海面控制器。 */
export interface Sea {
  /** 0.2–2.4 的速度倍率；线性作用在漂移与高光上。 */
  setSpeed(speed: number): void;
  /** 销毁：断开 observer、停掉循环。 */
  destroy(): void;
}

/**
 * 把一块 canvas 变成活的海面。
 * @param canvas - 目标画布（其父元素决定尺寸）。
 * @param options - 初始速度与降级策略。
 * @returns 控制器。
 */
export function mountSea(
  canvas: HTMLCanvasElement,
  options: { speed?: number; reducedMotion?: boolean } = {},
): Sea {
  const ctx = canvas.getContext('2d', { alpha: true });
  if (ctx === null) return { setSpeed() {}, destroy() {} };

  let speed = options.speed ?? 1;
  let scale = START_SCALE;
  let width = 1;
  let height = 1;
  let palette: Palette = FALLBACK_PALETTE;
  let frame = 0;
  let running = false;
  let destroyed = false;
  let last = 0;
  let origin = 0;
  let windowFrames = 0;
  let windowTime = 0;
  let stable = 0;
  let skipNext = false;

  const resizeSurface = (): void => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(1, Math.round(rect.width));
    height = Math.max(1, Math.round(rect.height));
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const ratio = Math.min(dpr, MAX_SCALE) * scale;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };

  /** 画一条波浪的波峰路径（1 次主频 + 1 次谐波，避免完美正弦的塑料感）。 */
  const traceCrest = (spec: LayerSpec, phase: number, bob: number): void => {
    const step = Math.max(10, Math.round(width / 96));
    const k = TAU / (spec.wl * width);
    const amp = spec.amp * height;
    const base = spec.base * height + bob;
    const at = (x: number): number =>
      base + amp * (Math.sin(x * k + phase) * 0.72 + Math.sin(x * k * 2.13 + phase * 1.45) * 0.28);
    ctx.moveTo(-step, at(-step));
    for (let x = 0; x <= width + step; x += step) ctx.lineTo(x, at(x));
  };

  const crestY = (spec: LayerSpec, phase: number, bob: number, x: number): number => {
    const k = TAU / (spec.wl * width);
    const amp = spec.amp * height;
    return spec.base * height + bob + amp * (Math.sin(x * k + phase) * 0.72 + Math.sin(x * k * 2.13 + phase * 1.45) * 0.28);
  };

  const draw = (now: number): void => {
    if (!running || destroyed) return;
    frame = requestAnimationFrame(draw);

    const dt = last === 0 ? 16 : now - last;
    last = now;

    // 帧预算保护：某一帧明显超预算时，下一帧直接跳过（≈30fps），
    // 让机器有时间追平，而不是把主线程压成连续掉帧。
    if (skipNext) {
      skipNext = false;
      return;
    }
    if (dt > 34) skipNext = true;

    // 自适应分辨率：帧时间超标就降采样，富裕时才回升（带滞回，避免抖动）。
    windowFrames += 1;
    windowTime += dt;
    if (windowFrames >= 30) {
      const avg = windowTime / windowFrames;
      if (avg > 20 && scale > MIN_SCALE) {
        scale = Math.max(MIN_SCALE, scale * 0.82);
        resizeSurface();
        stable = 0;
      } else if (avg < 9.5 && scale < MAX_SCALE) {
        stable += 1;
        if (stable >= 2) {
          scale = Math.min(MAX_SCALE, scale * 1.12);
          resizeSurface();
          stable = 0;
        }
      } else {
        stable = 0;
      }
      windowFrames = 0;
      windowTime = 0;
    }

    const t = (now - origin) / 1000;
    const speedMul = Math.max(0.2, speed);

    ctx.clearRect(0, 0, width, height);

    // 地平线冷光
    const horizon = ctx.createLinearGradient(0, 0, 0, height * 0.62);
    horizon.addColorStop(0, palette.horizon);
    horizon.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = horizon;
    ctx.fillRect(0, 0, width, height * 0.62);

    const bob = Math.sin(t * 0.55) * height * 0.006;

    for (let i = 0; i < LAYERS.length; i += 1) {
      const spec = LAYERS[i]!;
      const pal = palette.layers[i]!;
      const phase = t * spec.speed * speedMul * 1.15;
      const bottom = height + 2;

      // 水面本体：波峰 → 浪身 → 深处
      ctx.beginPath();
      traceCrest(spec, phase, bob);
      ctx.lineTo(width + 12, bottom);
      ctx.lineTo(-12, bottom);
      ctx.closePath();
      const fill = ctx.createLinearGradient(
        0,
        (spec.base - spec.amp) * height + bob,
        0,
        height,
      );
      fill.addColorStop(0, pal.crest);
      fill.addColorStop(0.28, pal.body);
      fill.addColorStop(1, pal.deep);
      ctx.fillStyle = fill;
      ctx.fill();

      // 随波流动的高光带：沿波峰扫过的分段白亮，模拟水体反光
      ctx.beginPath();
      traceCrest(spec, phase, bob);
      ctx.lineWidth = i === 2 ? 2.6 : 1.6;
      const sheen = ctx.createLinearGradient(0, 0, width, 0);
      const shift = (t * spec.speed * speedMul * 0.09) % 1;
      for (let s = 0; s <= 10; s += 1) {
        const p = s / 10;
        const wave = Math.sin((p + shift) * TAU * 1.5);
        const alpha = Math.max(0, wave) * spec.sheen;
        sheen.addColorStop(p, `rgba(255,255,255,${alpha.toFixed(3)})`);
      }
      ctx.strokeStyle = sheen;
      ctx.stroke();

      // 波峰细碎浪花：固定的伪随机分布 + 随时间缓慢漂移与闪烁
      const count = Math.round((width / 30) * spec.foam);
      ctx.fillStyle = palette.foam;
      for (let f = 0; f < count; f += 1) {
        const seed = (f * 78.233) % 1;
        const drift = (seed + t * 0.012 * spec.speed * speedMul) % 1;
        const x = drift * (width + 120) - 60;
        const y = crestY(spec, phase, bob, x) - 1 + Math.sin(f * 12.9898 + t * 0.9) * 1.6;
        const twinkle = 0.16 + 0.5 * Math.abs(Math.sin(f * 37.719 + t * 1.35));
        const size = 0.9 + ((f * 13) % 7) * 0.28;
        ctx.globalAlpha = Math.min(1, twinkle * spec.foam);
        ctx.fillRect(x, y, size, size);
      }
      ctx.globalAlpha = 1;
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

  resizeSurface();
  palette = readPalette(canvas, FALLBACK_PALETTE);

  const observer = new ResizeObserver(() => {
    resizeSurface();
  });
  observer.observe(canvas);

  const themeObserver = new MutationObserver(() => {
    palette = readPalette(canvas, FALLBACK_PALETTE);
  });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });

  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') start();
    else stop();
  };
  document.addEventListener('visibilitychange', onVisibility);

  if (options.reducedMotion === true) {
    // 尊重降低动效偏好：只画一帧静态海面。
    running = true;
    origin = performance.now();
    const paint = (): void => {
      running = true;
      draw(performance.now());
      running = false;
    };
    paint();
    running = false;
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
