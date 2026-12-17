/**
 * 强度滑块的两种落地方式。
 *
 * 1. `EffortRow` —— 注册进宿主的 `conversation.input.dock`（「输入卡上方的整宽条目」），
 *    是一个**真正的 Flex 行**：占满 composer 宽度、坐在工作区行与输入卡之间，
 *    与输入框同宽、留出呼吸间距。有会话时（`zone !== undefined`）宿主就会渲染它。
 * 2. `EffortDock` —— 纯欢迎页（还没有会话，dock 槽不渲染）时的兜底：
 *    绝对定位浮在输入组上方，位置按宿主的 `[data-composer-card]` 实测换算。
 *    一旦真正的行出现，CSS 会把浮层隐藏（避免出现两个滑块）。
 *
 * 两者共用 `useEffortState()`：档位来自宿主模型选择服务，拖动即时改浪速，
 * 防抖 350ms 写回宿主（从下一轮请求生效）。
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import EffortSlider from './EffortSlider.js';
import {
  FALLBACK_LEVELS,
  readEffort,
  subscribeEffort,
  writeEffort,
  type EffortLevel,
} from './effort-bridge.js';
import { getLevel, getLevelCount, setLevel, setLevelCount } from './sea-speed.js';

/** 写回宿主的防抖时间（毫秒）。 */
const COMMIT_DEBOUNCE_MS = 350;

/** 滑块状态与提交函数（两种落地方式共用）。 */
interface EffortBinding {
  labels: string[];
  value: number;
  commit: (level: number) => void;
}

/**
 * 绑定宿主真实档位。
 * @returns 展示用标签、受控值与提交函数。
 */
function useEffortState(): EffortBinding {
  const [levels, setLevels] = useState<EffortLevel[]>([...FALLBACK_LEVELS]);
  const [value, setValue] = useState<number>(() => Math.min(FALLBACK_LEVELS.length, Math.max(1, getLevel())));
  const commitTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    // 目录是懒创建的：第一次读成功后，再挂订阅（外部改档位也能同步）。
    let unsubscribe: (() => void) | undefined;

    const sync = (): void => {
      const state = readEffort();
      if (!alive || state === null) return;
      if (unsubscribe === undefined) unsubscribe = subscribeEffort(() => sync());
      const list = state.levels.length >= 2 ? state.levels : [...FALLBACK_LEVELS];
      setLevels(list);
      if (list.length !== getLevelCount()) setLevelCount(list.length);
      const index = list.findIndex((level) => level.id === state.currentId) + 1;
      if (index > 0) {
        setValue(index);
        setLevel(index);
      }
    };

    sync();
    const retryA = window.setTimeout(sync, 400);
    const retryB = window.setTimeout(sync, 1500);

    return () => {
      alive = false;
      window.clearTimeout(retryA);
      window.clearTimeout(retryB);
      unsubscribe?.();
    };
  }, []);

  const commit = useCallback(
    (next: number): void => {
      setValue(next);
      const levelId = levels[next - 1]?.id;
      if (levelId === undefined) return;
      if (commitTimer.current !== undefined) window.clearTimeout(commitTimer.current);
      commitTimer.current = window.setTimeout(() => {
        void writeEffort(levelId);
      }, COMMIT_DEBOUNCE_MS);
    },
    [levels],
  );

  useEffect(
    () => () => {
      if (commitTimer.current !== undefined) window.clearTimeout(commitTimer.current);
    },
    [],
  );

  return { labels: levels.map((level) => level.name), value, commit };
}

/**
 * 独立一整行的大号胶囊滑块（宿主 `conversation.input.dock` 条目）。
 * @returns 与输入卡同宽的一行。
 */
export function EffortRow(): ReactElement {
  const { labels, value, commit } = useEffortState();
  return (
    <div className="dsh-effort-row">
      <EffortSlider labels={labels} value={value} onCommit={commit} />
    </div>
  );
}

/**
 * 纯欢迎页的浮层版滑块（没有会话、dock 槽不渲染时的兜底）。
 * @returns 定位在输入组上方的胶囊；测量不到输入卡时不渲染。
 */
export function EffortDock(): ReactElement | null {
  const { labels, value, commit } = useEffortState();
  const [position, setPosition] = useState<{ x: number; y: number; width: number } | null>(null);

  useEffect(() => {
    let alive = true;

    const place = (): void => {
      if (!alive) return;
      const host = document.querySelector('[data-composer-card]');
      const body = document.querySelector('[data-conversation-content]');
      if (host === null || body === null) {
        setPosition(null);
        return;
      }
      const hostRect = host.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      if (hostRect.width < 20 || hostRect.height < 10) {
        setPosition(null);
        return;
      }
      // 坐在「输入卡 + 上方那一行」整组之上，18px 呼吸间距；宽度与输入卡一致。
      const row = document.querySelector('[data-slot="conversation.hero.workspace"]')?.parentElement;
      const rowRect = row?.getBoundingClientRect();
      const anchorTop = rowRect !== undefined && rowRect.height > 4 ? rowRect.top : hostRect.top;
      setPosition({
        x: hostRect.left - bodyRect.left + hostRect.width / 2,
        y: anchorTop - bodyRect.top - 18,
        width: Math.max(280, Math.min(hostRect.width, bodyRect.width - 32)),
      });
    };

    place();
    const raf = requestAnimationFrame(place);
    const observer = new ResizeObserver(place);
    const host = document.querySelector('[data-composer-card]');
    if (host !== null) observer.observe(host);
    const row = document.querySelector('[data-slot="conversation.hero.workspace"]')?.parentElement;
    if (row !== null && row !== undefined) observer.observe(row);
    window.addEventListener('resize', place);
    const settleA = window.setTimeout(place, 220);
    const settleB = window.setTimeout(place, 900);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.clearTimeout(settleA);
      window.clearTimeout(settleB);
    };
  }, []);

  if (position === null) return null;

  return (
    <div
      className="dsh-effort-dock"
      style={
        {
          left: `${position.x}px`,
          top: `${position.y}px`,
          width: `${position.width}px`,
        } as CSSProperties
      }
    >
      <EffortSlider labels={labels} value={value} onCommit={commit} />
    </div>
  );
}

export default EffortDock;
