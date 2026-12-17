/**
 * 「推理强度」与宿主模型选择器之间的桥。
 *
 * 完全不 import 任何 Harness Client 包：只通过 Cordis 的运行时服务名字符串
 * 取得宿主自己的模型选择服务（`modelDirectories`）—— 也正是宿主 UI 自己用的
 * 那条路径，所以读/写都与原生菜单天然同步。
 *
 *   读：directory.store.getSnapshot() → { current, groups[].models[].reasoning }
 *   写：directory.select({ provider, model, reasoningEffort })
 *
 * sessionId 取自宿主写好的语义属性 `[data-conversation-content][data-conversation-session]`。
 * 没有会话（纯欢迎页）时读不到，此时滑块只驱动海浪速度并把等级记在本地。
 */

/** 一个可选档位。 */
export interface EffortLevel {
  id: string;
  name: string;
}

/** 当前可选档位与实际取值。 */
export interface EffortState {
  levels: EffortLevel[];
  currentId: string | undefined;
  /** provider/model 用于写回；缺失时只能读不能写。 */
  provider: string | undefined;
  model: string | undefined;
  writable: boolean;
}

/** 任何 Cordis 上下文（只用到 get）。 */
interface ContextLike {
  get?: (name: string) => unknown;
}

/** 兜底档位：常见推理适配器（含 DeepSeek 模型）的 reasoningEffort 值域。 */
export const FALLBACK_LEVELS: readonly EffortLevel[] = [
  { id: 'off', name: '关' },
  { id: 'low', name: '低' },
  { id: 'high', name: '高' },
  { id: 'max', name: '最高' },
];

let rootCtx: ContextLike | null = null;

/** 由插件入口注入根上下文。 */
export function installEffortBridge(ctx: ContextLike): void {
  rootCtx = ctx;
}

/** 宿主当前会话 id（无会话时为 undefined）。 */
function sessionIdFromDom(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const host = document.querySelector('[data-conversation-content]');
  const raw = host?.getAttribute('data-conversation-session');
  return raw === null || raw === undefined || raw === '' ? undefined : raw;
}

/** 取得宿主的模型目录对象（可能不存在）。 */
function directoryFor(sessionId: string): ModelDirectoryLike | undefined {
  const ctx = rootCtx;
  if (ctx === null || typeof ctx.get !== 'function') return undefined;
  const service = ctx.get('modelDirectories') as { directoryFor?: (id: string) => unknown } | undefined;
  if (service === undefined || typeof service.directoryFor !== 'function') return undefined;
  try {
    return service.directoryFor(sessionId) as ModelDirectoryLike | undefined;
  } catch {
    // 无绑定的 session 会抛：当作不可用。
    return undefined;
  }
}

interface ModelDirectoryLike {
  store?: {
    getSnapshot?: () => DirectorySnapshot | undefined;
    subscribe?: (fn: () => void) => () => void;
  };
  select?: (selection: { provider: string; model: string; reasoningEffort?: string }) => Promise<unknown>;
}

interface DirectorySnapshot {
  current?: { provider?: string; model?: string; reasoningEffort?: string } | null;
  groups?: ReadonlyArray<{
    models?: ReadonlyArray<{
      id?: string;
      reasoning?: {
        efforts?: ReadonlyArray<{ id?: string; name?: string }>;
        defaultEffort?: string;
      };
    }>;
  }>;
}

/** 读取当前强度状态；不可用时返回 null。 */
export function readEffort(): EffortState | null {
  const sessionId = sessionIdFromDom();
  if (sessionId === undefined) return null;
  const directory = directoryFor(sessionId);
  const snapshot = directory?.store?.getSnapshot?.();
  if (snapshot === undefined) return null;

  const current = snapshot.current ?? undefined;
  const modelId = current?.model;
  const model =
    snapshot.groups === undefined
      ? undefined
      : snapshot.groups.flatMap((group) => group.models ?? []).find((entry) => entry.id === modelId);
  const reasoning = model?.reasoning;
  const levels: EffortLevel[] = (reasoning?.efforts ?? [])
    .filter((level): level is { id: string; name?: string } => typeof level.id === 'string' && level.id !== '')
    .map((level) => ({ id: level.id, name: level.name ?? level.id }));
  const currentId = current?.reasoningEffort ?? reasoning?.defaultEffort;

  return {
    levels: levels.length >= 2 ? levels : [],
    currentId,
    provider: current?.provider,
    model: modelId,
    writable:
      typeof directory?.select === 'function' &&
      current?.provider !== undefined &&
      modelId !== undefined,
  };
}

/** 订阅宿主模型目录的变化。 */
export function subscribeEffort(listener: () => void): () => void {
  const sessionId = sessionIdFromDom();
  if (sessionId === undefined) return () => {};
  const directory = directoryFor(sessionId);
  const store = directory?.store;
  if (store === undefined || typeof store.subscribe !== 'function') return () => {};
  return store.subscribe(listener);
}

/** 把强度写回宿主（从下一轮请求生效）。 */
export async function writeEffort(levelId: string): Promise<boolean> {
  const sessionId = sessionIdFromDom();
  if (sessionId === undefined) return false;
  const directory = directoryFor(sessionId);
  const state = readEffort();
  if (directory === undefined || state === null) return false;
  if (!state.writable || state.provider === undefined || state.model === undefined) return false;
  if (typeof directory.select !== 'function') return false;
  try {
    const result = (await directory.select({
      provider: state.provider,
      model: state.model,
      reasoningEffort: levelId,
    })) as { ok?: boolean } | undefined;
    return result?.ok !== false;
  } catch {
    return false;
  }
}
