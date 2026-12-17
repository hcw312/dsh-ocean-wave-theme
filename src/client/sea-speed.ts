/**
 * 「推理等级 ↔ 海浪速度」的单例状态。
 *
 * 一个数字同时驱动三处：
 *   1. 欢迎页 canvas 海面的漂移/高光速度；
 *   2. 对话页 CSS 波浪的 animation-duration（通过 :root 上的 --sea-speed）；
 *   3. 滑块本身的显示值。
 *
 * 等级到速度是**线性**映射：等级越高，浪越快，且每升一级的增量相同。
 */

const STORAGE_KEY = 'dsh-ocean-wave:level';

/** 速度下限（1 级）。 */
const SPEED_MIN = 0.6;
/** 速度上限（最高级）。 */
const SPEED_MAX = 2.2;

/** 等级数量由调用方（滑块）决定；默认 5 级。 */
let levelCount = 5;
let level = 3;

type Listener = (level: number, speed: number) => void;
const listeners = new Set<Listener>();

/** 等级 → 速度（线性）。 */
export function speedOf(levelValue: number, count = levelCount): number {
  const max = Math.max(2, count);
  const clamped = Math.min(max, Math.max(1, Math.round(levelValue)));
  return SPEED_MIN + ((SPEED_MAX - SPEED_MIN) * (clamped - 1)) / (max - 1);
}

/** 把速度写到 :root，供 CSS 波浪使用。 */
function publish(speed: number): void {
  if (typeof document !== 'undefined') {
    document.documentElement.style.setProperty('--sea-speed', speed.toFixed(3));
  }
}

/** 读回上次选择的等级。 */
function restore(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number.parseInt(raw, 10);
      if (Number.isFinite(parsed)) level = parsed;
    }
  } catch {
    // 隐私模式下 localStorage 可能不可用：忽略即可。
  }
  level = Math.min(levelCount, Math.max(1, level));
  publish(speedOf(level));
}

if (typeof window !== 'undefined') restore();

/** 当前等级。 */
export function getLevel(): number {
  return level;
}

/** 当前速度倍率。 */
export function getSpeed(): number {
  return speedOf(level);
}

/** 等级总数。 */
export function getLevelCount(): number {
  return levelCount;
}

/** 设置等级总数（首次渲染时由滑块定义）。 */
export function setLevelCount(count: number): void {
  levelCount = Math.max(2, Math.round(count));
  level = Math.min(levelCount, Math.max(1, level));
  publish(speedOf(level));
  for (const listener of listeners) listener(level, getSpeed());
}

/** 改等级并广播。 */
export function setLevel(next: number): void {
  const clamped = Math.min(levelCount, Math.max(1, Math.round(next)));
  if (clamped === level) return;
  level = clamped;
  try {
    localStorage.setItem(STORAGE_KEY, String(level));
  } catch {
    // 写不进去也不影响本次会话。
  }
  publish(speedOf(level));
  for (const listener of listeners) listener(level, getSpeed());
}

/** 订阅等级变化。 */
export function subscribe(fn: Listener): () => void {
  listeners.add(fn);
  fn(level, getSpeed());
  return () => {
    listeners.delete(fn);
  };
}
