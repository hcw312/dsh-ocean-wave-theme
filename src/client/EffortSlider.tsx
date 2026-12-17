/**
 * 推理强度滑块（同时驱动海浪速度）。
 *
 * 视觉：深海亚克力 —— 半透明胶囊 + 静态磨砂颗粒 + 内高光 + 发光滑块。
 * 交互：原生 `<input type="range">`（键盘可达、无障碍语义完整，没有自绘指针逻辑）。
 * 联动：等级 → 速度是**线性**的（`speedOf`），所以每一级的浪速增量相同。
 *
 * 两种模式：
 *   - 受控（传 `value` + `onCommit`）：显示宿主的真实档位；
 *   - 自管（不传）：直接读写本插件的等级 store。
 */
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { getLevel, getLevelCount, getSpeed, setLevel, subscribe } from './sea-speed.js';

/** 组件参数。 */
export interface EffortSliderProps {
  /** 每一级的显示名，从低到高。 */
  labels?: string[];
  /** 受控值（1 起）。不传则由内部 store 驱动。 */
  value?: number;
  /** 用户改变档位时回调（受控模式）。 */
  onCommit?: (level: number) => void;
  /** 是否显示速度倍率。 */
  showSpeed?: boolean;
}

/** 默认占位标签。 */
const DEFAULT_LABELS = ['1', '2', '3', '4', '5'];

/**
 * 深海风推理强度滑块。
 * @param props - 标签、受控值与回调。
 * @returns 胶囊滑块。
 */
export function EffortSlider({ labels, value, onCommit, showSpeed = true }: EffortSliderProps): ReactElement {
  const names = labels !== undefined && labels.length >= 2 ? labels : DEFAULT_LABELS;
  const count = names.length;
  const controlled = typeof value === 'number' && Number.isFinite(value);
  const [internal, setInternal] = useState<number>(() => Math.min(getLevelCount(), Math.max(1, getLevel())));

  useEffect(() => {
    const unsubscribe = subscribe((next) => {
      setInternal(next);
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const level = Math.min(count, Math.max(1, controlled ? (value as number) : internal));
  const progress = count > 1 ? ((level - 1) / (count - 1)) * 100 : 0;
  const activeLabel = names[level - 1] ?? '';

  return (
    <div
      className="dsh-effort"
      role="group"
      aria-label="推理强度（同时控制海浪速度）"
      style={{ '--effort-progress': `${progress.toFixed(1)}%` } as CSSProperties}
    >
      <span className="dsh-effort__caption" aria-hidden="true">
        推理
      </span>
      <input
        className="dsh-effort__range"
        type="range"
        min={1}
        max={count}
        step={1}
        value={level}
        aria-label="推理强度"
        aria-valuetext={activeLabel}
        onChange={(event) => {
          const next = Number.parseInt(event.currentTarget.value, 10);
          if (!Number.isFinite(next)) return;
          // 浪速立即跟随（拖动手感），具体设置由 onCommit 去防抖写入。
          setLevel(next);
          if (!controlled) setInternal(next);
          onCommit?.(next);
        }}
      />
      <span className="dsh-effort__value">{activeLabel}</span>
      {showSpeed && (
        <span className="dsh-effort__speed" aria-hidden="true">
          ×{getSpeed().toFixed(1)}
        </span>
      )}
    </div>
  );
}

export default EffortSlider;
