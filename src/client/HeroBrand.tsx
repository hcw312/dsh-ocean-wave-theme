/**
 * 欢迎界面（空白会话）的深海场景。
 *
 * 结构（自上而下即绘制顺序）：
 *   - 斜射光带 + 远景鲸群（普通 DOM，静态图层，只有极慢的 transform 动画）；
 *   - 呼吸光晕；
 *   - **海面**：一块 canvas（`mountSea`），单层、可自适应分辨率，画出三层
 *     透视波浪、随波流动的高光带和波峰浪花；
 *   - 鲸鱼舞台：涟漪、水面反光、会呼吸的大鲸鱼、上升气泡；
 *   - 四周影调收束（vignette）。
 *
 * 上一版的 3D CSS 波浪（perspective + translateZ + SVG + mask）在实机上会被
 * 合成器退化成逐帧重栅格，已整体删除；现在整块海面只有一层 canvas 在动。
 */
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import EffortDock from './EffortDock.js';
import { mountRipples } from './ripples.js';
import { mountSea } from './sea.js';
import { getSpeed, subscribe } from './sea-speed.js';
import { WHALE_PATH, WHALE_VIEWBOX } from './whale.js';
import { pathCentroid } from './whale-centroid.js';

/** 宿主传入的展示参数。 */
export interface HeroBrandProps {
  /** 宿主请求的方形边长（px）。 */
  size?: number;
  /** 宿主保留的标记几何类名。 */
  className?: string;
}

const VB = `0 0 ${WHALE_VIEWBOX.width} ${WHALE_VIEWBOX.height}`;

/**
 * 鲸鱼的**面积形心**（用户单位）。涟漪以它为圆心，而不是包围盒中心 ——
 * 这条鲸鱼身体在左、尾鳍在右，包围盒中心会偏右约 3% 宽度。
 */
const WHALE_CENTROID = pathCentroid(WHALE_PATH, {
  x: WHALE_VIEWBOX.width / 2,
  y: WHALE_VIEWBOX.height / 2,
});

/** 远景点缀：三只极淡的鲸在深水背景里缓慢游过。 */
interface DriftSpec {
  top: string;
  width: string;
  opacity: number;
  duration: string;
  delay: string;
}

const DRIFT: DriftSpec[] = [
  { top: '17%', width: '20px', opacity: 0.55, duration: '54s', delay: '-6s' },
  { top: '31%', width: '13px', opacity: 0.4, duration: '72s', delay: '-30s' },
  { top: '9%', width: '9px', opacity: 0.32, duration: '88s', delay: '-52s' },
];

/** 气泡：固定 6 颗，尺寸/速度/相位在 CSS 里按 nth-child 指定。 */
const BUBBLES = [1, 2, 3, 4, 5, 6];

/**
 * 整块深海场景。
 * @returns 只由绝对定位图层组成的装饰树。
 */
function AbyssStage(): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rippleRef = useRef<HTMLCanvasElement | null>(null);
  const whaleRef = useRef<SVGSVGElement | null>(null);
  const [rippleBox, setRippleBox] = useState<{ left: number; top: number; size: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return undefined;

    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const sea = mountSea(canvas, { speed: getSpeed(), reducedMotion: reduced });
    const unsubscribe = subscribe((_level, speed) => {
      sea.setSpeed(speed);
    });

    return () => {
      unsubscribe();
      sea.destroy();
    };
  }, []);

  // 涟漪：把画布中心精确放到鲸鱼形心上（随鲸鱼实测尺寸换算）
  useEffect(() => {
    const whale = whaleRef.current;
    if (whale === null) return undefined;

    const place = (): void => {
      const rect = whale.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      if (rect.width > 0) {
        setRippleBox({
          left: (WHALE_CENTROID.x / WHALE_VIEWBOX.width) * rect.width,
          top: (WHALE_CENTROID.y / WHALE_VIEWBOX.height) * rect.height,
          size: Math.max(rect.width, rect.height) * 2.4,
        });
      }
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(whale);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, []);

  // 涟漪渲染器
  useEffect(() => {
    const rippleCanvas = rippleRef.current;
    if (rippleCanvas === null) return undefined;
    const reduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const field = mountRipples(rippleCanvas, { speed: getSpeed(), reducedMotion: reduced });
    const unsubscribe = subscribe((_level, speed) => {
      field.setSpeed(speed);
    });
    return () => {
      unsubscribe();
      field.destroy();
    };
  }, []);

  return (
    <div className="dsh-abyss-stage" aria-hidden="true">
      {/* 鲸鱼渐变（标题旁的内联标记与舞台上的大鲸鱼共用） */}
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="dsh-abyss-grad-whale" x1="0" y1="0" x2="0.35" y2="1">
            <stop offset="0%" className="dsh-abyss-stop-a" />
            <stop offset="52%" className="dsh-abyss-stop-b" />
            <stop offset="100%" className="dsh-abyss-stop-c" />
          </linearGradient>
          <linearGradient id="dsh-abyss-grad-sheen" x1="0.1" y1="0" x2="0.7" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.38" />
            <stop offset="45%" stopColor="#ffffff" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>

      <div className="dsh-abyss-rays" />

      {DRIFT.map((spec, index) => (
        <svg
          key={index}
          className="dsh-abyss-drift"
          viewBox={VB}
          width="0"
          aria-hidden="true"
          style={{
            top: spec.top,
            width: spec.width,
            height: 'auto',
            animationDuration: spec.duration,
            animationDelay: spec.delay,
            '--abyss-drift-o': spec.opacity,
          } as CSSProperties}
        >
          <path d={WHALE_PATH} fill="currentColor" />
        </svg>
      ))}

      <div className="dsh-abyss-glow" />

      {/* 海面：整块场景里唯一逐帧重绘的东西，也只有它一层。 */}
      <div className="dsh-abyss-sea">
        <canvas ref={canvasRef} className="dsh-abyss-canvas" />
      </div>

      <div className="dsh-abyss-hero">
        {/* 涟漪画布：中心 = 鲸鱼面积形心，尺寸取鲸鱼的 2.4 倍见方 */}
        <canvas
          ref={rippleRef}
          className="dsh-abyss-ripple-canvas"
          aria-hidden="true"
          style={
            rippleBox === null
              ? undefined
              : {
                  left: `${rippleBox.left}px`,
                  top: `${rippleBox.top}px`,
                  width: `${rippleBox.size}px`,
                  height: `${rippleBox.size}px`,
                }
          }
        />

        <div className="dsh-abyss-reflection" />

        <div className="dsh-abyss-whale-wrap">
          <svg ref={whaleRef} className="dsh-abyss-whale" viewBox={VB} aria-hidden="true">
            <path d={WHALE_PATH} fill="url(#dsh-abyss-grad-whale)" />
            <path d={WHALE_PATH} fill="url(#dsh-abyss-grad-sheen)" />
          </svg>
        </div>

        <div className="dsh-abyss-bubbles">
          {BUBBLES.map((n) => (
            <span key={n} className="dsh-abyss-bubble" />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * 空白会话的品牌标记槽位占位者：标题前的小鲸鱼 + 整页深海舞台。
 * @param props - 宿主传入的展示参数。
 * @returns 槽位内容。
 */
export function HeroBrand({ size = 34, className }: HeroBrandProps): ReactElement {
  const height = (size * WHALE_VIEWBOX.height) / WHALE_VIEWBOX.width;

  return (
    <Fragment>
      <svg
        className={className === undefined ? 'dsh-abyss-mark' : `${className} dsh-abyss-mark`}
        width={size}
        height={height}
        viewBox={VB}
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id="dsh-abyss-grad-mark" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0%" className="dsh-abyss-stop-a" />
            <stop offset="55%" className="dsh-abyss-stop-b" />
            <stop offset="100%" className="dsh-abyss-stop-c" />
          </linearGradient>
        </defs>
        <path d={WHALE_PATH} fill="url(#dsh-abyss-grad-mark)" />
      </svg>
      <AbyssStage />
      {/* 强度滑块浮在输入卡正上方（不占用宿主布局）。 */}
      <EffortDock />
    </Fragment>
  );
}

export default HeroBrand;
