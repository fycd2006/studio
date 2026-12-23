import { fabric } from "fabric";

/**
 * 手繪藍圖的幾何規則：誰是誰的文字、箭頭接在誰身上、拖曳時對齊到哪裡。
 *
 * 這些關係都從位置推算，不存進教案：存檔格式沒有變，以前畫的圖也適用。
 */

export interface Point { x: number; y: number }
export interface Box { left: number; top: number; right: number; bottom: number }

const GAP = 7;
const REACH = 14;

export const boxOf = (object: fabric.Object): Box => {
  const { left, top, width, height } = object.getBoundingRect(true, true);
  return { left, top, right: left + width, bottom: top + height };
};
const centerOf = (box: Box): Point => ({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });
const areaOf = (box: Box) => (box.right - box.left) * (box.bottom - box.top);

export const isText = (object?: fabric.Object | null): object is fabric.IText => object instanceof fabric.IText;
const isRound = (object: fabric.Object) => object.type === "circle" || object.type === "ellipse";
export const isShape = (object?: fabric.Object | null) =>
  ["rect", "circle", "ellipse", "triangle"].includes(object?.type ?? "");
/** 箭頭可以接、拖曳時可以對齊的東西 */
const isSolid = (object: fabric.Object) => isShape(object) || object.type === "image" || isText(object);

// ---------------------------------------------------------------- 箭頭

type Command = [string, ...number[]];
const commandsOf = (object: fabric.Object) => (object as fabric.Path).path as unknown as Command[] | undefined;

/** 箭頭是「一條線加兩撇」的路徑；自由手繪的線不會長這樣。 */
export const isArrow = (object?: fabric.Object | null): object is fabric.Path =>
  object?.type === "path" && commandsOf(object)?.map(([name]) => name).join("") === "MLMLL";

export function arrowPath(from: Point, to: Point, width: number) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const head = 9 + width * 2;
  const wing = (turn: number) => `${to.x - head * Math.cos(angle + turn)} ${to.y - head * Math.sin(angle + turn)}`;
  return `M ${from.x} ${from.y} L ${to.x} ${to.y} M ${wing(0.5)} L ${to.x} ${to.y} L ${wing(-0.5)}`;
}

export function arrowEnds(arrow: fabric.Path): [Point, Point] {
  const commands = commandsOf(arrow)!;
  const offset = (arrow as unknown as { pathOffset: Point }).pathOffset;
  const matrix = arrow.calcTransformMatrix();
  const at = ([, x, y]: Command) =>
    fabric.util.transformPoint(new fabric.Point(x - offset.x, y - offset.y), matrix) as Point;
  return [at(commands[0]), at(commands[1])];
}

export function moveArrow(arrow: fabric.Path, from: Point, to: Point) {
  const next = new fabric.Path(arrowPath(from, to, arrow.strokeWidth ?? 4), { strokeWidth: arrow.strokeWidth });
  const { path, pathOffset, width, height, left, top } = next as fabric.Path & { pathOffset: Point };
  arrow.set({ path, pathOffset, width, height, originX: "left", originY: "top", left, top,
    scaleX: 1, scaleY: 1, angle: 0, skewX: 0, skewY: 0, flipX: false, flipY: false, dirty: true } as Partial<fabric.Path>);
  arrow.setCoords();
}

/** 從圖形中心往 toward 方向，走到圖形外緣再留一點空隙。 */
export function edgePoint(shape: fabric.Object, toward: Point): Point {
  const box = boxOf(shape);
  const center = centerOf(box);
  const dx = toward.x - center.x;
  const dy = toward.y - center.y;
  if (!dx && !dy) return center;
  const halfWidth = (box.right - box.left) / 2 + GAP;
  const halfHeight = (box.bottom - box.top) / 2 + GAP;
  const ratio = isRound(shape)
    ? 1 / Math.hypot(dx / halfWidth, dy / halfHeight)
    : Math.min(halfWidth / Math.abs(dx || 1e-6), halfHeight / Math.abs(dy || 1e-6));
  return { x: center.x + dx * ratio, y: center.y + dy * ratio };
}

/** 這個點碰到的圖形；大框裡有小圖形時，以最小的為準。 */
export function shapeAt(objects: fabric.Object[], point: Point, reach = REACH, skip?: fabric.Object | null) {
  let found: fabric.Object | null = null;
  let size = Infinity;
  for (const object of objects) {
    if (object === skip || !isSolid(object) || (isText(object) && ownerOf(objects, object))) continue;
    const box = boxOf(object);
    const center = centerOf(box);
    const x = Math.abs(point.x - center.x) / ((box.right - box.left) / 2 + reach);
    const y = Math.abs(point.y - center.y) / ((box.bottom - box.top) / 2 + reach);
    if ((isRound(object) ? Math.hypot(x, y) : Math.max(x, y)) > 1 || areaOf(box) >= size) continue;
    found = object;
    size = areaOf(box);
  }
  return found;
}

// ---------------------------------------------------------------- 圖形裡的字

/** 文字放在圖形正中間，就算是那個圖形的字。 */
export function ownerOf(objects: fabric.Object[], text: fabric.Object) {
  const middle = centerOf(boxOf(text));
  let found: fabric.Object | null = null;
  let size = Infinity;
  for (const object of objects) {
    if (!isShape(object)) continue;
    const box = boxOf(object);
    const center = centerOf(box);
    const near = Math.max(6, Math.min(box.right - box.left, box.bottom - box.top) * 0.12);
    if (Math.hypot(center.x - middle.x, center.y - middle.y) > near || areaOf(box) >= size) continue;
    found = object;
    size = areaOf(box);
  }
  return found;
}

export const labelOf = (objects: fabric.Object[], shape: fabric.Object) => isShape(shape)
  ? (objects.find((object) => isText(object) && ownerOf(objects, object) === shape) as fabric.IText | undefined) ?? null
  : null;

/** 字比圖形寬就縮小，太短的也不會放得比 max 大。 */
export function fitLabel(label: fabric.IText, shape: fabric.Object, max = 22) {
  const box = boxOf(shape);
  label.set({ scaleX: 1, scaleY: 1, fontSize: max });
  const room = (box.right - box.left) * 0.84;
  if ((label.width ?? 0) > room) label.set({ fontSize: Math.max(11, Math.floor((max * room) / label.width!)) });
  const { x, y } = centerOf(box);
  label.set({ originX: "center", originY: "center", left: x, top: y });
  label.setCoords();
}

// ---------------------------------------------------------------- 一起移動

/** 在圖形移動「之前」記下誰跟著它；移動後呼叫回傳的函式，字和箭頭就會到位。 */
export function follow(objects: fabric.Object[], shape: fabric.Object) {
  const label = labelOf(objects, shape);
  const arrows = objects.filter(isArrow).flatMap((arrow) => {
    const ends = arrowEnds(arrow);
    const touched = ends.map((end) => shapeAt(objects, end));
    if (touched[0] === touched[1]) return [];
    const index = touched.indexOf(shape);
    return index < 0 ? [] : [{ arrow, index, far: ends[1 - index], other: touched[1 - index] }];
  });
  return () => {
    const center = centerOf(boxOf(shape));
    if (label) {
      const { x, y } = label.getCenterPoint();
      label.set({ left: (label.left ?? 0) + center.x - x, top: (label.top ?? 0) + center.y - y });
      label.setCoords();
    }
    for (const { arrow, index, far, other } of arrows) {
      const near = edgePoint(shape, other ? centerOf(boxOf(other)) : far);
      const end = other ? edgePoint(other, center) : far;
      moveArrow(arrow, index ? end : near, index ? near : end);
    }
  };
}

// ---------------------------------------------------------------- 對齊

export interface Guide { axis: "x" | "y"; at: number }

/** 靠近別的圖形的中線或邊線就吸過去。中線優先，排隊形時才會在同一條線上。 */
export function snap(box: Box, others: Box[], reach: number) {
  const nearest = (from: "left" | "top", to: "right" | "bottom") => {
    const own = [box[from], (box[from] + box[to]) / 2, box[to]];
    let best: { move: number; at: number; score: number } | null = null;
    for (const other of others) {
      [other[from], (other[from] + other[to]) / 2, other[to]].forEach((at, i) => own.forEach((value, j) => {
        const move = at - value;
        const score = Math.abs(move) + (i === 1 && j === 1 ? 0 : reach);
        if (Math.abs(move) < reach && (!best || score < best.score)) best = { move, at, score };
      }));
    }
    return best as { move: number; at: number } | null;
  };
  const x = nearest("left", "right");
  const y = nearest("top", "bottom");
  const guides: Guide[] = [];
  if (x) guides.push({ axis: "x", at: x.at });
  if (y) guides.push({ axis: "y", at: y.at });
  return { dx: x?.move ?? 0, dy: y?.move ?? 0, guides };
}

export const snapTargets = (objects: fabric.Object[], moving: fabric.Object) => objects
  .filter((object) => object !== moving && isSolid(object) && !(isText(object) && ownerOf(objects, object)))
  .map(boxOf);

// ---------------------------------------------------------------- 複製

/** 「隊員3」複製後變成「隊員4」；已經有 4 就往下找。 */
export function nextLabel(text: string, existing: string[]) {
  const match = /^(.*?)(\d+)$/.exec(text);
  if (!match) return text;
  const used = existing.flatMap((other) => {
    const same = /^(.*?)(\d+)$/.exec(other);
    return same?.[1] === match[1] ? [Number(same[2])] : [];
  });
  return match[1] + (Math.max(Number(match[2]), ...used) + 1);
}

/** 複製品放右邊第一個空位；右邊滿了就換到下面一排。 */
export function freeSpot(box: Box, others: Box[], limit: number) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  const taken = (dx: number, dy: number) => others.some((other) => other.left < box.right + dx && other.right > box.left + dx &&
    other.top < box.bottom + dy && other.bottom > box.top + dy);
  for (let dx = width + 20; box.right + dx <= limit; dx += 20) if (!taken(dx, 0)) return { dx, dy: 0 };
  let dy = height + 20;
  while (taken(0, dy) && dy < height * 20) dy += 20;
  return { dx: 0, dy };
}

/** 白紙上看不見的淺色。以前暗色模式預設用白筆，那些圖要留在深色紙上才看得到。 */
export function hasLightInk(objects: fabric.Object[]) {
  return objects.some((object) => {
    const ink = isText(object) ? object.fill : object.stroke;
    if (typeof ink !== "string" || object.type === "image") return false;
    const [red, green, blue, alpha] = new fabric.Color(ink).getSource() ?? [0, 0, 0, 1];
    return (alpha ?? 1) > 0.2 && 0.2126 * red + 0.7152 * green + 0.0722 * blue > 200;
  });
}
