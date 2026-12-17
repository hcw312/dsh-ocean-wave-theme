/**
 * 鲸鱼路径的「面积形心」。
 *
 * 涟漪必须和鲸鱼的**视觉重心**同心，而不是它的矩形包围盒中心 —— 这条鲸鱼
 * 身体在左、尾鳍在右，包围盒中心会明显偏右，涟漪看起来就会"歪"。
 *
 * 做法：把路径里的绝对 M/C/L/Z 命令展平成多边形，用鞋带公式求每个子路径的
 * 有向面积与形心，再按面积加权合并。纯数学、无光栅化，模块加载时算一次。
 */

/** 一个二维点。 */
export interface Point {
  x: number;
  y: number;
}

/** 每个三次贝塞尔展平的段数（14 段足够精确到 0.01 用户单位）。 */
const FLATTEN_STEPS = 14;

/** 把 `d` 字符串展平成若干闭合多边形（用户单位）。 */
function flattenPath(d: string): Point[][] {
  const tokens = d.match(/[A-Za-z]|-?\d*\.?\d+(?:[eE][-+]?\d+)?/g);
  if (tokens === null) return [];

  const polygons: Point[][] = [];
  let current: Point[] = [];
  let cursor: Point = { x: 0, y: 0 };
  let subpathStart: Point = { x: 0, y: 0 };
  let index = 0;

  const readPoint = (): Point | undefined => {
    const x = Number.parseFloat(tokens[index] ?? '');
    const y = Number.parseFloat(tokens[index + 1] ?? '');
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
    index += 2;
    return { x, y };
  };

  while (index < tokens.length) {
    const command = tokens[index];
    if (command === undefined) break;
    index += 1;

    switch (command.toUpperCase()) {
      case 'M': {
        const point = readPoint();
        if (point === undefined) break;
        if (current.length >= 3) polygons.push(current);
        current = [point];
        cursor = point;
        subpathStart = point;
        break;
      }
      case 'L': {
        const point = readPoint();
        if (point === undefined) break;
        current.push(point);
        cursor = point;
        break;
      }
      case 'C': {
        const c1 = readPoint();
        const c2 = readPoint();
        const end = readPoint();
        if (c1 === undefined || c2 === undefined || end === undefined) break;
        for (let step = 1; step <= FLATTEN_STEPS; step += 1) {
          const t = step / FLATTEN_STEPS;
          const mt = 1 - t;
          current.push({
            x: mt * mt * mt * cursor.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * end.x,
            y: mt * mt * mt * cursor.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * end.y,
          });
        }
        cursor = end;
        break;
      }
      case 'Z': {
        if (current.length >= 3) polygons.push(current);
        current = [];
        cursor = subpathStart;
        break;
      }
      default:
        // 本路径只含 M/C/L/Z；未知命令直接跳过。
        break;
    }
    // 防御：如果命令后面跟着数字但没有命令字母（重复上一命令），这里不再续读。
  }

  if (current.length >= 3) polygons.push(current);
  return polygons;
}

/** 单个多边形的有向面积与形心。 */
function polygonMoment(points: Point[]): { area: number; x: number; y: number } {
  let twiceArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const cross = a.x * b.y - b.x * a.y;
    twiceArea += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  const area = twiceArea / 2;
  if (Math.abs(area) < 1e-9) return { area: 0, x: 0, y: 0 };
  return {
    area,
    x: cx / (3 * twiceArea),
    y: cy / (3 * twiceArea),
  };
}

/**
 * 计算路径的面积形心（用户单位）。
 * @param d - SVG path 的 `d`。
 * @param fallback - 解析失败时的兜底（通常是包围盒中心）。
 * @returns 形心坐标。
 */
export function pathCentroid(d: string, fallback: Point): Point {
  const polygons = flattenPath(d);
  let totalArea = 0;
  let sumX = 0;
  let sumY = 0;
  for (const polygon of polygons) {
    const moment = polygonMoment(polygon);
    if (moment.area === 0) continue;
    totalArea += moment.area;
    sumX += moment.x * moment.area;
    sumY += moment.y * moment.area;
  }
  if (Math.abs(totalArea) < 1e-9) return fallback;
  return { x: sumX / totalArea, y: sumY / totalArea };
}
