"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fabric } from "fabric";
import {
  BringToFront, Check, Circle, CopyPlus, Ellipsis, Eraser, Film, Focus, Hand, Image as ImageIcon, Minus, MousePointer2,
  MoveUpRight, Pencil, Plus, Redo2, Square, Trash2, Triangle, Type, Undo2,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { ContextBar, type BarItem } from "@/components/editor/ContextBar";
import { prepareClipboardImage } from "@/lib/editor-image";
import {
  arrowEnds, arrowPath, boxOf, edgePoint, fitLabel, follow, freeSpot, hasLightInk, isArrow, isShape, isText,
  labelOf, moveArrow, nextLabel, ownerOf, shapeAt, snap, snapTargets, type Guide, type Point,
} from "@/lib/drawing";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface FabricCanvasProps {
  initialData?: string | null;
  initialHeight?: number | null;
  onSave: (data: string, height: number, image: string) => void;
  /** 手機：平常只是一張圖，點了才全螢幕編輯，捲動頁面時不會誤畫。 */
  mobile?: boolean;
  /** 手機：一開始就進全螢幕編輯 */
  startFullscreen?: boolean;
  /** 和整份教案共用的復原。全螢幕時只有上一步是藍圖才能按，不會默默改到別的欄位。 */
  history: { undo: () => void; redo: () => void; canUndoDrawing: boolean; canRedoDrawing: boolean };
  /** 教案還放得下多少位元組的圖片。藍圖和內文存在同一份文件，超過上限會整份存不進去。 */
  getImageBudget?: () => number;
}

const drawTools = [
  ["select", "選取和移動", MousePointer2], ["pen", "畫筆", Pencil], ["arrow", "箭頭", MoveUpRight],
  ["rect", "方塊", Square], ["circle", "圓形", Circle], ["text", "文字", Type], ["eraser", "橡皮擦", Eraser],
] as const;
const moreTools = [["line", "直線", Minus], ["triangle", "三角形", Triangle], ["pan", "移動畫面", Hand]] as const;
type Tool = (typeof drawTools)[number][0] | (typeof moreTools)[number][0];
const hints: Partial<Record<Tool, string>> = {
  arrow: "從一個圖形拉到另一個，箭頭會跟著走", rect: "拖曳畫出方塊", circle: "拖曳畫出圓形",
  triangle: "拖曳畫出三角形", line: "拖曳畫出直線", text: "點要放文字的地方", eraser: "滑過要擦掉的東西",
};
const identity = () => [1, 0, 0, 1, 0, 0];
const palette = [
  ["#336699", "深藍"], ["#ef4444", "紅色"], ["#22a052", "綠色"], ["#f97316", "橘色"], ["#000000", "黑色"],
] as const;
const widths = [[2, "細線"], [4, "中線"], [8, "粗線"]] as const;
const textSizes = [[16, "小字"], [22, "中字"], [34, "大字"]] as const;
const ORANGE = "#f97316";
const PINK = "#e11d8f";
const MAX_BLUEPRINT_GIF_FRAMES = 12;

function drawBlueprintRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function buildStepCounts(totalObjects: number, maxFrames: number): number[] {
  if (totalObjects <= 0) return [];
  if (totalObjects <= maxFrames) {
    return Array.from({ length: totalObjects }, (_, i) => i + 1);
  }
  const counts: number[] = [];
  for (let i = 0; i < maxFrames; i++) {
    const next = Math.max(1, Math.min(totalObjects, Math.round(((i + 1) * totalObjects) / maxFrames)));
    if (counts[counts.length - 1] !== next) counts.push(next);
  }
  if (counts[counts.length - 1] !== totalObjects) counts.push(totalObjects);
  return counts;
}

/**
 * 透過獨立離屏 StaticCanvas 逐步重繪物件（1..k，超過 12 個自動分批），
 * 完全不動到編輯中的 live canvas 狀態。
 */
async function captureBlueprintStepSnapshots(
  canvas: fabric.Canvas,
): Promise<Array<{ data: Uint8ClampedArray; width: number; height: number }>> {
  const liveObjects = canvas.getObjects();
  const area = bounds(canvas, 24);
  if (!liveObjects.length || !area || area.width <= 0 || area.height <= 0) return [];

  const frameW = 800;
  const frameH = 540;
  const cardX = 24;
  const cardY = 92;
  const cardW = frameW - cardX * 2;
  const cardH = frameH - cardY - 24;
  const innerPad = 16;
  const innerW = cardW - innerPad * 2;
  const innerH = cardH - innerPad * 2;
  const usesLightInk = hasLightInk(liveObjects);
  const snapshotJson = canvas.toJSON();

  const offscreenEl = document.createElement("canvas");
  offscreenEl.width = innerW;
  offscreenEl.height = innerH;

  const staticCanvas = new fabric.StaticCanvas(offscreenEl, {
    width: innerW,
    height: innerH,
    backgroundColor: "transparent",
    enableRetinaScaling: false,
    renderOnAddRemove: false,
  });

  try {
    await new Promise<void>((resolve) => {
      staticCanvas.loadFromJSON(snapshotJson, () => resolve());
    });

    const clonedObjects = staticCanvas.getObjects();
    if (!clonedObjects.length) return [];

    const scale = Math.max(0.1, Math.min(2, innerW / area.width, innerH / area.height));
    staticCanvas.setViewportTransform([
      scale,
      0,
      0,
      scale,
      (innerW - area.width * scale) / 2 - area.left * scale,
      (innerH - area.height * scale) / 2 - area.top * scale,
    ]);

    const originalVisible = clonedObjects.map((obj) => obj.visible !== false);
    const stepCounts = buildStepCounts(clonedObjects.length, MAX_BLUEPRINT_GIF_FRAMES);

    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = frameW;
    frameCanvas.height = frameH;
    const ctx = frameCanvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("瀏覽器無法建立 2D 畫布");

    const fontStack =
      '"Inter", "PingFang TC", "Microsoft JhengHei", "Noto Sans TC", system-ui, -apple-system, sans-serif';
    const snapshots: Array<{ data: Uint8ClampedArray; width: number; height: number }> = [];

    for (let stepIdx = 0; stepIdx < stepCounts.length; stepIdx++) {
      const visibleCount = stepCounts[stepIdx];
      clonedObjects.forEach((obj, objIdx) => {
        obj.visible = objIdx < visibleCount && originalVisible[objIdx];
      });
      staticCanvas.renderAll();

      // Warm daylight paper background + campfire-orange top bar
      ctx.fillStyle = "#F6F2EB";
      ctx.fillRect(0, 0, frameW, frameH);
      ctx.fillStyle = "#C03F0C";
      ctx.fillRect(0, 0, frameW, 4);

      // Header title & step pill
      ctx.font = `700 20px ${fontStack}`;
      ctx.fillStyle = "#251D18";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText("場地手繪藍圖 · 繪製步驟", cardX, 40);

      const pillText = `步驟 ${stepIdx + 1} / ${stepCounts.length}`;
      ctx.font = `700 14px ${fontStack}`;
      const pillW = Math.ceil(ctx.measureText(pillText).width + 28);
      const pillH = 30;
      const pillX = frameW - cardX - pillW;
      const pillY = 25;
      drawBlueprintRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fillStyle = "#C03F0C";
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 1);

      // Step progress bar
      const barY = 70;
      const barH = 6;
      drawBlueprintRoundedRect(ctx, cardX, barY, cardW, barH, barH / 2);
      ctx.fillStyle = "#E5DDD0";
      ctx.fill();
      const fillW = Math.max(barH, Math.round((cardW * (stepIdx + 1)) / stepCounts.length));
      drawBlueprintRoundedRect(ctx, cardX, barY, fillW, barH, barH / 2);
      ctx.fillStyle = "#C03F0C";
      ctx.fill();

      // Drawing paper card
      drawBlueprintRoundedRect(ctx, cardX, cardY, cardW, cardH, 14);
      ctx.fillStyle = usesLightInk ? "#14191C" : "#FFFFFF";
      ctx.fill();
      ctx.strokeStyle = "rgba(37, 29, 24, 0.10)";
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.drawImage(offscreenEl, cardX + innerPad, cardY + innerPad);

      const imageData = ctx.getImageData(0, 0, frameW, frameH);
      snapshots.push({ data: imageData.data, width: frameW, height: frameH });

      // Yield briefly to keep UI responsive during multi-frame rasterization
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    return snapshots;
  } finally {
    staticCanvas.dispose();
  }
}

/** 選取框的外觀。只影響畫面，不會存進教案。 */
function decorate(object: fabric.Object) {
  object.set({
    borderColor: ORANGE, borderDashArray: [5, 4], cornerColor: "#fff", cornerStrokeColor: ORANGE, cornerStyle: "circle",
    cornerSize: 13, touchCornerSize: 40, transparentCorners: false, padding: 6,
  } as Partial<fabric.Object>);
  object.setControlsVisibility({ ml: false, mr: false, mt: false, mb: false });
  // 斜線的外框很大，只有點到線才算點到它
  if (object.type === "path" || object.type === "line") object.perPixelTargetFind = true;
  if (!isArrow(object)) return;
  object.hasBorders = false;
  const end = (index: 0 | 1) => new fabric.Control({
    positionHandler: (_size, _matrix, target) => {
      const point = arrowEnds(target as fabric.Path)[index];
      return fabric.util.transformPoint(new fabric.Point(point.x, point.y), target.canvas?.viewportTransform ?? identity());
    },
    actionHandler: (_event, { target }, x, y) => {
      const arrow = target as fabric.Path;
      const ends = arrowEnds(arrow);
      const objects = arrow.canvas?.getObjects() ?? [];
      const fixed = ends[1 - index];
      const shape = shapeAt(objects, { x, y }, 4);
      const moved = shape ? edgePoint(shape, fixed) : { x, y };
      moveArrow(arrow, index ? fixed : moved, index ? moved : fixed);
      return true;
    },
    cursorStyle: "move",
    actionName: "arrowEnd",
  } as Partial<fabric.Control>);
  object.controls = { from: end(0), to: end(1) };
}

function bounds(canvas: fabric.Canvas, padding: number) {
  const objects = canvas.getObjects().map((object) => object.getBoundingRect(true, true));
  if (!objects.length) return null;
  const left = Math.min(...objects.map((object) => object.left)) - padding;
  const top = Math.min(...objects.map((object) => object.top)) - padding;
  const right = Math.max(...objects.map((object) => object.left + object.width)) + padding;
  const bottom = Math.max(...objects.map((object) => object.top + object.height)) + padding;
  return { left, top, width: right - left, height: bottom - top };
}

function fitDrawing(canvas: fabric.Canvas, onlyWhenClipped = false) {
  const area = bounds(canvas, 28);
  if (onlyWhenClipped) {
    const visible = area && area.left >= 0 && area.top >= 0 &&
      area.left + area.width <= canvas.getWidth() && area.top + area.height <= canvas.getHeight();
    if (!area || visible) return canvas.getZoom();
  }
  const scale = area ? Math.max(0.2, Math.min(1.5, canvas.getWidth() / area.width, canvas.getHeight() / area.height)) : 1;
  canvas.setViewportTransform(area
    ? [scale, 0, 0, scale, (canvas.getWidth() - area.width * scale) / 2 - area.left * scale,
      (canvas.getHeight() - area.height * scale) / 2 - area.top * scale]
    : identity());
  canvas.requestRenderAll();
  return scale;
}

function preview(canvas: fabric.Canvas) {
  const area = bounds(canvas, 18);
  if (!area) return "";
  const viewport = canvas.viewportTransform ?? identity();
  const multiplier = Math.min(1.5, 1000 / Math.max(area.width, area.height));
  canvas.setViewportTransform(identity());
  try {
    const thumbnail = canvas.toCanvasElement(multiplier, area);
    const context = thumbnail.getContext("2d");
    const paper = () => {
      if (!context) return;
      context.globalCompositeOperation = "destination-over";
      context.fillStyle = "#fff";
      context.fillRect(0, 0, thumbnail.width, thumbnail.height);
    };
    // 補上白紙，暗色模式的閱讀畫面才看得到深色線條；以前用淺色筆畫的圖維持透明
    if (!hasLightInk(canvas.getObjects())) paper();
    const png = thumbnail.toDataURL("image/png");
    if (png.length < 155_000) return png;
    paper();
    return thumbnail.toDataURL("image/jpeg", 0.72);
  } finally {
    canvas.setViewportTransform(viewport);
  }
}

function pointerScreen(event: Event) {
  const pointer = "touches" in event ? (event as TouchEvent).touches[0] : event as MouseEvent;
  return pointer ? { x: pointer.clientX, y: pointer.clientY } : null;
}

/** fabric 打字用的隱藏輸入框放在畫布裡，位置也要從畫布算起；照原本從整頁算，瀏覽器會把畫布捲走。 */
function typeInside(text: fabric.IText, host: HTMLElement) {
  const target = text as fabric.IText & {
    hiddenTextareaContainer?: HTMLElement;
    _calcTextareaPosition: () => ReturnType<fabric.IText["_calcTextareaPosition"]>;
  };
  if (target.hiddenTextareaContainer === host) return;
  target.hiddenTextareaContainer = host;
  const original = target._calcTextareaPosition;
  target._calcTextareaPosition = function (this: typeof target) {
    const position = original.call(this);
    const offset = (this.canvas as unknown as { _offset: { left: number; top: number } } | undefined)?._offset;
    if (!offset) return position;
    return { ...position, left: `${parseFloat(position.left) - offset.left}px`, top: `${parseFloat(position.top) - offset.top}px` };
  };
}

function createShape(tool: Tool, from: Point, to: Point, color: string, strokeWidth: number) {
  const width = Math.abs(to.x - from.x);
  const height = Math.abs(to.y - from.y);
  const style = {
    left: (from.x + to.x) / 2, top: (from.y + to.y) / 2, originX: "center", originY: "center",
    lockScalingFlip: true, stroke: color, fill: color + "20", strokeWidth, strokeUniform: true,
  };
  const line = { stroke: color, strokeWidth, strokeUniform: true, strokeLineCap: "round" as const };
  switch (tool) {
    case "rect": return new fabric.Rect({ ...style, width, height, rx: 4, ry: 4 });
    case "circle": return new fabric.Circle({ ...style, radius: 40, scaleX: Math.max(width, 1) / 80, scaleY: Math.max(height, 1) / 80 });
    case "triangle": return new fabric.Triangle({ ...style, width, height });
    case "line": return new fabric.Line([from.x, from.y, to.x, to.y], line);
    case "arrow": return new fabric.Path(arrowPath(from, to, strokeWidth), { ...line, fill: "", strokeLineJoin: "round" });
    default: return null;
  }
}
const defaultSize: Partial<Record<Tool, Point>> = { rect: { x: 100, y: 72 }, circle: { x: 64, y: 64 }, triangle: { x: 84, y: 76 } };

type Selected = "text" | "shape" | "line" | "image" | "many" | null;
function selectionKind(canvas: fabric.Canvas): Selected {
  const objects = canvas.getActiveObjects();
  if (objects.length !== 1) return objects.length ? "many" : null;
  if (isText(objects[0])) return "text";
  if (isShape(objects[0])) return "shape";
  return objects[0].type === "image" ? "image" : "line";
}

function summarizeCanvas(canvas: fabric.Canvas): string {
  const objects = canvas.getObjects();
  if (objects.length === 0) return "目前手繪藍圖為空白";
  let textCount = 0;
  let shapeCount = 0;
  let arrowCount = 0;
  let imageCount = 0;
  let strokeCount = 0;
  for (const obj of objects) {
    if (isText(obj)) textCount++;
    else if (isArrow(obj)) arrowCount++;
    else if (isShape(obj)) shapeCount++;
    else if (obj.type === "image") imageCount++;
    else strokeCount++;
  }
  const parts: string[] = [];
  if (shapeCount) parts.push(`${shapeCount} 個圖形`);
  if (textCount) parts.push(`${textCount} 段文字`);
  if (arrowCount) parts.push(`${arrowCount} 個箭頭`);
  if (strokeCount) parts.push(`${strokeCount} 筆線條`);
  if (imageCount) parts.push(`${imageCount} 張圖片`);
  return `手繪藍圖，包含 ${objects.length} 個物件（${parts.join("、")}）`;
}

export function FabricCanvas({ initialData, initialHeight, onSave, mobile = false, startFullscreen = false, history, getImageBudget }: FabricCanvasProps) {
  const summaryId = useId();
  const [canvasSummary, setCanvasSummary] = useState("目前手繪藍圖為空白");
  const slot = useRef<HTMLDivElement>(null);
  // 畫布放在自己的容器裡，全螢幕時整個搬到 body：不受頁面縮放影響，也不用重新載入圖
  const [holder] = useState(() => document.createElement("div"));
  const board = useRef<HTMLDivElement>(null);
  const canvasElement = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const instance = useRef<fabric.Canvas | null>(null);
  const saved = useRef("");
  const incoming = useRef(initialData);
  const save = useRef(onSave);
  const loading = useRef(false);
  /** 手勢做到一半（正在拉方塊、擦東西）先不存，放開才算一步。 */
  const gesturing = useRef(false);
  const refit = useRef(false);
  const clipboard = useRef<fabric.Object | null>(null);
  const command = useRef<Tool>("select");
  const collect = useRef<() => void>(() => {});
  const editLabel = useRef<(shape: fabric.Object) => void>(() => {});
  const { resolvedTheme } = useTheme();
  const { toast } = useToast();
  const [tool, setActiveTool] = useState<Tool>("select");
  const [ink, setInk] = useState<string>(palette[0][0]);
  const [brushSize, setBrushSize] = useState<number>(4);
  const [textSize, setTextSize] = useState<number>(22);
  const [zoom, setZoom] = useState(1);
  const [selected, setSelected] = useState<Selected>(null);
  const [lightInk, setLightInk] = useState(false);
  const [objectCount, setObjectCount] = useState(0);
  const [isExportingGif, setIsExportingGif] = useState(false);
  const [fullscreen, setFullscreen] = useState(startFullscreen);
  const brush = useRef({ color: ink, width: brushSize, text: textSize });
  const height = Math.min(720, Math.max(380, initialHeight ?? 500));
  const drawingHeight = useRef(height);
  const full = mobile && fullscreen;
  const previewOnly = mobile && !fullscreen;
  const previewOnlyRef = useRef(previewOnly);
  previewOnlyRef.current = previewOnly;
  const darkPaper = resolvedTheme === "dark" && lightInk;

  useEffect(() => { save.current = onSave; }, [onSave]);
  useEffect(() => { drawingHeight.current = height; }, [height]);

  useLayoutEffect(() => {
    const parent = full ? document.body : slot.current;
    if (!parent) return;
    holder.dataset.mobile = mobile ? "yes" : "";
    holder.className = full ? "fixed inset-x-0 z-[90]" : "";
    refit.current = true;
    parent.appendChild(holder);
    if (!full) {
      holder.removeAttribute("style");
      return;
    }
    // 跟著看得見的範圍走，鍵盤跳出來時工具列才不會被蓋住
    const viewport = window.visualViewport;
    const place = () => {
      holder.style.top = `${viewport?.offsetTop ?? 0}px`;
      holder.style.height = `${viewport?.height ?? window.innerHeight}px`;
    };
    place();
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = "hidden";
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      document.documentElement.style.overflow = overflow;
    };
  }, [full, holder, mobile]);
  useEffect(() => () => holder.remove(), [holder]);

  const setTool = useCallback((next: Tool) => {
    command.current = next;
    setActiveTool(next);
    const canvas = instance.current;
    if (!canvas) return;
    canvas.isDrawingMode = next === "pen";
    canvas.selection = next === "select";
    canvas.skipTargetFind = next !== "select";
    canvas.defaultCursor = next === "pan" ? "grab" : next === "select" ? "default" : "crosshair";
    if (next !== "select") canvas.discardActiveObject();
    canvas.requestRenderAll();
  }, []);

  const publish = useCallback((canvas: fabric.Canvas, data: string) => {
    saved.current = data;
    const objects = canvas.getObjects();
    setLightInk(hasLightInk(objects));
    setObjectCount(objects.length);
    setCanvasSummary(summarizeCanvas(canvas));
    save.current(data, drawingHeight.current, preview(canvas));
  }, []);

  const loadDrawing = useCallback((canvas: fabric.Canvas, data: string | null | undefined, done: () => void) => {
    loading.current = true;
    canvas.discardActiveObject();
    const finish = () => {
      if (instance.current !== canvas) return;
      loading.current = false;
      const objects = canvas.getObjects();
      setLightInk(hasLightInk(objects));
      setObjectCount(objects.length);
      setCanvasSummary(summarizeCanvas(canvas));
      canvas.requestRenderAll();
      done();
    };
    try {
      canvas.loadFromJSON(data?.trim().startsWith("{") ? data : { objects: [] }, finish);
    } catch {
      canvas.clear();
      finish();
    }
  }, []);

  useEffect(() => {
    const element = canvasElement.current;
    const host = board.current;
    if (!element || !host) return;
    const canvas = new fabric.Canvas(element, {
      backgroundColor: "transparent", preserveObjectStacking: true, targetFindTolerance: 10,
      selectionColor: "rgba(249,115,22,.1)", selectionBorderColor: ORANGE,
    });
    instance.current = canvas;
    const pen = new fabric.PencilBrush(canvas);
    pen.color = brush.current.color;
    pen.width = brush.current.width;
    canvas.freeDrawingBrush = pen;
    canvas.getSelectionElement().style.touchAction = previewOnlyRef.current ? "pan-y" : "none";
    canvas.on("object:added", ({ target }) => {
      if (target) decorate(target);
      setObjectCount(canvas.getObjects().length);
    });
    canvas.on("object:removed", () => {
      setObjectCount(canvas.getObjects().length);
    });
    setTool("select");

    // 點到圖形裡的字，等於點到那個圖形；要改字再點一下
    const findTarget = canvas.findTarget.bind(canvas);
    canvas.findTarget = (event, skipGroup) => {
      const target = findTarget(event, skipGroup) as fabric.Object | undefined;
      if (!isText(target) || target.isEditing) return target as fabric.Object;
      return ownerOf(canvas.getObjects(), target) ?? target;
    };

    const keepEditingVisible = () => {
      const text = canvas.getActiveObject();
      const viewport = canvas.viewportTransform;
      if (!isText(text) || !text.isEditing || !viewport) return;
      const over = boxOf(text).bottom * canvas.getZoom() + viewport[5] - (canvas.getHeight() - 16);
      if (over > 0) viewport[5] -= over;
      canvas.setViewportTransform(viewport);
    };
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = host;
      if (!width || !height || (canvas.getWidth() === width && canvas.getHeight() === height)) return;
      canvas.setDimensions({ width, height });
      canvas.calcOffset();
      if (refit.current && !loading.current) {
        refit.current = false;
        setZoom(fitDrawing(canvas, !holder.dataset.mobile));
      }
      keepEditingVisible();
      canvas.requestRenderAll();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    // ------------------------------------------------ 存檔
    let queued = false;
    let typing: ReturnType<typeof setTimeout> | undefined;
    const commit = () => {
      clearTimeout(typing);
      if (loading.current || gesturing.current) return;
      const data = JSON.stringify(canvas.toJSON());
      if (data !== saved.current) publish(canvas, data);
    };
    const collectChange = () => {
      if (loading.current || queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (instance.current === canvas) commit();
      });
    };
    collect.current = collectChange;
    for (const event of ["object:modified", "object:added", "object:removed", "path:created", "text:editing:exited"]) {
      canvas.on(event, collectChange);
    }
    // 打字停下來再存，復原才是一段一段，不是一個字一個字
    canvas.on("text:changed", () => {
      clearTimeout(typing);
      typing = setTimeout(commit, 600);
    });
    for (const event of ["selection:created", "selection:updated", "selection:cleared"]) {
      canvas.on(event, () => {
        setSelected(selectionKind(canvas));
        const object = canvas.getActiveObject();
        if (!object || object instanceof fabric.ActiveSelection) return;
        const color = isText(object) ? object.fill : object.stroke;
        if (object.type !== "image" && typeof color === "string" && color) setInk(color);
        if (isText(object)) setTextSize(object.fontSize ?? 22);
        else if (object.type !== "image") setBrushSize(object.strokeWidth ?? 4);
      });
    }

    // ------------------------------------------------ 文字
    const startText = (text: fabric.IText) => {
      typeInside(text, host);
      canvas.setActiveObject(text);
      text.enterEditing();
      text.selectAll();
      canvas.requestRenderAll();
    };
    const addText = (options: fabric.ITextOptions) => {
      gesturing.current = true; // 還沒打字的空白文字不要存
      const text = new fabric.IText("", {
        fontFamily: "sans-serif", fontSize: brush.current.text, fill: brush.current.color, lockScalingFlip: true, ...options,
      });
      canvas.add(text);
      return text;
    };
    let labelled: fabric.Object | null = null;
    editLabel.current = (shape) => {
      const label = labelOf(canvas.getObjects(), shape);
      labelled = shape;
      const { x, y } = shape.getCenterPoint();
      startText(label ?? addText({
        left: x, top: y, originX: "center", originY: "center", textAlign: "center",
        fill: typeof shape.stroke === "string" ? shape.stroke : brush.current.color, fontSize: 22,
      }));
    };
    canvas.on("text:changed", ({ target }) => {
      if (isText(target) && target.text) gesturing.current = false;
    });
    canvas.on("text:editing:entered", ({ target }) => {
      // 小於 16px 的輸入框，iPhone 會自動把整頁放大
      if (isText(target) && target.hiddenTextarea) target.hiddenTextarea.style.fontSize = "16px";
    });
    canvas.on("text:editing:exited", ({ target }) => {
      const shape = labelled;
      labelled = null;
      gesturing.current = false;
      if (!isText(target)) return;
      if (!target.text?.trim()) canvas.remove(target);
      else if (shape) fitLabel(target, shape);
      canvas.requestRenderAll();
    });

    // ------------------------------------------------ 拖曳
    let pan: Point | null = null;
    let drag: { from: Point; shape: fabric.Object | null; object: fabric.Object | null } | null = null;
    let moving: { target: fabric.Object; apply: () => void; others: ReturnType<typeof boxOf>[] } | null = null;
    let guides: Guide[] = [];
    let hot: fabric.Object | null = null;
    let lastTap = { target: null as fabric.Object | null, at: 0 };
    let touched = false;

    const erase = (event: Event) => {
      canvas.skipTargetFind = false;
      const target = canvas.findTarget(event as MouseEvent, false) as fabric.Object | undefined;
      canvas.skipTargetFind = true;
      if (!target) return;
      const label = labelOf(canvas.getObjects(), target);
      canvas.remove(target, ...(label ? [label] : []));
    };

    canvas.on("mouse:down", ({ e, target }) => {
      if (loading.current) return;
      touched = false;
      if (isText(target)) typeInside(target, host);
      if (!(isText(target) && target.isEditing)) host.focus({ preventScroll: true });
      const mode = command.current;
      if (mode === "pan") {
        pan = pointerScreen(e);
        canvas.setCursor("grabbing");
      } else if (mode === "select") {
        const single = target && !(target instanceof fabric.ActiveSelection);
        const objects = canvas.getObjects();
        moving = single ? { target, apply: follow(objects, target), others: snapTargets(objects, target) } : null;
      } else if (mode === "eraser") {
        gesturing.current = true;
        erase(e);
      } else if (mode !== "pen") {
        const from = canvas.getPointer(e);
        drag = { from, shape: mode === "arrow" ? shapeAt(canvas.getObjects(), from, 4) : null, object: null };
      }
    });
    canvas.on("mouse:move", ({ e }) => {
      if (pan && canvas.viewportTransform) {
        const point = pointerScreen(e);
        if (!point) return;
        const scale = host.getBoundingClientRect().width / host.clientWidth || 1;
        canvas.viewportTransform[4] += (point.x - pan.x) / scale;
        canvas.viewportTransform[5] += (point.y - pan.y) / scale;
        pan = point;
        canvas.requestRenderAll();
        return;
      }
      if (command.current === "eraser" && gesturing.current) return erase(e);
      if (!drag || command.current === "text") return;
      let to: Point = canvas.getPointer(e);
      let { from } = drag;
      if (!drag.object && Math.hypot(to.x - from.x, to.y - from.y) * canvas.getZoom() < 5) return;
      gesturing.current = true;
      if (command.current === "arrow") {
        const others = canvas.getObjects().filter((object) => object !== drag?.object);
        hot = shapeAt(others, to, 4, drag.shape);
        const { shape } = drag;
        if (shape) from = edgePoint(shape, hot ? hot.getCenterPoint() : to);
        if (hot) to = edgePoint(hot, shape ? shape.getCenterPoint() : from);
      }
      if (drag.object) canvas.remove(drag.object);
      drag.object = createShape(command.current, from, to, brush.current.color, brush.current.width);
      if (drag.object) canvas.add(drag.object);
      canvas.requestRenderAll();
    });

    canvas.on("object:moving", ({ target }) => {
      touched = true;
      if (!target || moving?.target !== target) return;
      if (!isArrow(target) && target.type !== "path" && target.type !== "line") {
        const reach = 8 / canvas.getZoom();
        const result = snap(boxOf(target), moving.others, reach);
        guides = result.guides;
        target.set({ left: (target.left ?? 0) + result.dx, top: (target.top ?? 0) + result.dy });
        // 不讓圖形被拖出看得見的範圍，拖出去就找不回來了
        const [scale, , , , x, y] = canvas.viewportTransform ?? identity();
        const box = boxOf(target);
        const push = (low: number, high: number, min: number, max: number) =>
          high - low > max - min ? 0 : Math.max(min - low, 0) || Math.min(max - high, 0);
        target.set({
          left: (target.left ?? 0) + push(box.left, box.right, -x / scale + 4, (canvas.getWidth() - x) / scale - 4),
          top: (target.top ?? 0) + push(box.top, box.bottom, -y / scale + 4, (canvas.getHeight() - y) / scale - 4),
        });
        target.setCoords();
      }
      moving.apply();
    });
    for (const event of ["object:scaling", "object:rotating"]) {
      canvas.on(event, ({ target }) => {
        touched = true;
        if (target && moving?.target === target) moving.apply();
      });
    }

    const endGesture = () => {
      pan = null;
      drag = null;
      moving = null;
      guides = [];
      hot = null;
      canvas.requestRenderAll();
    };
    canvas.on("mouse:up", ({ target }) => {
      const mode = command.current;
      if (pan) {
        canvas.setViewportTransform(canvas.viewportTransform ?? identity());
        canvas.setCursor("grab");
      }
      if (mode === "eraser") {
        gesturing.current = false;
        collectChange();
      } else if (mode === "text" && drag) {
        const { from } = drag;
        const objects = canvas.getObjects();
        const under = shapeAt(objects, from, 0);
        const text = under && isText(under) ? under : null;
        setTool("select");
        if (text) startText(text);
        else if (isShape(under)) editLabel.current(under!);
        else startText(addText({ left: from.x, top: from.y, originX: "left", originY: "center" }));
      } else if (drag) {
        const size = defaultSize[mode];
        const { from } = drag;
        gesturing.current = false;
        let { object } = drag;
        if (!object && size) {
          // 只點一下沒有拖，就放一個常用大小的
          object = createShape(mode, { x: from.x - size.x / 2, y: from.y - size.y / 2 },
            { x: from.x + size.x / 2, y: from.y + size.y / 2 }, brush.current.color, brush.current.width);
          if (object) canvas.add(object);
        }
        // 箭頭和直線常常連著畫，留在同一個工具；方塊圓形畫完接著就是移動或寫字
        if (object && size) {
          setTool("select");
          canvas.setActiveObject(object);
        }
        collectChange();
      } else if (mode === "select") {
        const again = target && !touched && lastTap.target === target && Date.now() - lastTap.at < 450;
        lastTap = { target: target && !touched ? target : null, at: Date.now() };
        if (again && isShape(target)) editLabel.current(target);
      }
      endGesture();
    });
    canvas.on("mouse:wheel", ({ e }) => {
      if (!(e instanceof WheelEvent) || (!e.ctrlKey && !e.metaKey)) return;
      const next = Math.max(0.2, Math.min(4, canvas.getZoom() * 0.998 ** e.deltaY));
      canvas.zoomToPoint(canvas.getPointer(e, true), next);
      setZoom(next);
      e.preventDefault();
    });
    canvas.on("after:render", () => {
      if (!guides.length && !hot) return;
      const context = canvas.getContext();
      const [scale, , , , x, y] = canvas.viewportTransform ?? identity();
      const ratio = (canvas as unknown as { getRetinaScaling: () => number }).getRetinaScaling();
      context.save();
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.strokeStyle = PINK;
      context.lineWidth = 1.25;
      context.beginPath();
      for (const { axis, at } of guides) {
        if (axis === "x") { context.moveTo(at * scale + x, 0); context.lineTo(at * scale + x, canvas.getHeight()); }
        else { context.moveTo(0, at * scale + y); context.lineTo(canvas.getWidth(), at * scale + y); }
      }
      if (hot) {
        const box = boxOf(hot);
        context.lineWidth = 2.5;
        context.rect(box.left * scale + x - 5, box.top * scale + y - 5,
          (box.right - box.left) * scale + 10, (box.bottom - box.top) * scale + 10);
      }
      context.stroke();
      context.restore();
    });

    // ------------------------------------------------ 兩指縮放
    let pinch: { distance: number; x: number; y: number } | null = null;
    const fingers = ({ touches }: TouchEvent) => {
      const rect = host.getBoundingClientRect();
      const [a, b] = [touches[0], touches[1]];
      return {
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
        x: (a.clientX + b.clientX) / 2 - rect.left, y: (a.clientY + b.clientY) / 2 - rect.top,
      };
    };
    const onTouchStart = (event: TouchEvent) => {
      if (previewOnlyRef.current || loading.current || event.touches.length < 2) return;
      const internals = canvas as unknown as {
        _isCurrentlyDrawing: boolean; _currentTransform: unknown; _groupSelector: unknown; contextTop: CanvasRenderingContext2D;
      };
      // Guard against accidental palm touches or 3+ contacts mid-stroke so in-progress strokes are never wiped.
      const hasStylus = Array.from(event.touches).some(
        (touch) => (touch as Touch & { touchType?: string }).touchType === "stylus"
      );
      if (event.touches.length > 2 || internals._isCurrentlyDrawing || hasStylus) {
        event.preventDefault();
        return;
      }
      const activeObj = canvas.getActiveObject();
      if (isText(activeObj) && activeObj.isEditing) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (pinch) return;
      // 第一根手指已經拖動或拉圖形時，才退回上一步存好的狀態
      const dirty = touched || Boolean(drag?.object) || gesturing.current;
      internals._isCurrentlyDrawing = false;
      internals._currentTransform = null;
      internals._groupSelector = null;
      canvas.clearContext(internals.contextTop);
      gesturing.current = false;
      touched = true; // 放開時不要當成點一下
      endGesture();
      if (dirty && saved.current) loadDrawing(canvas, saved.current, () => {});
      pinch = fingers(event);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (previewOnlyRef.current || !pinch) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.touches.length < 2 || !canvas.viewportTransform) return;
      const next = fingers(event);
      const [scale, , , , x, y] = canvas.viewportTransform;
      const zoomed = Math.max(0.2, Math.min(4, scale * next.distance / pinch.distance));
      canvas.setViewportTransform([zoomed, 0, 0, zoomed,
        next.x - (pinch.x - x) * zoomed / scale, next.y - (pinch.y - y) * zoomed / scale]);
      setZoom(zoomed);
      pinch = next;
    };
    const onTouchEnd = (event: TouchEvent) => { if (!event.touches.length) pinch = null; };
    const active = { capture: true, passive: false };
    host.addEventListener("touchstart", onTouchStart, active);
    host.addEventListener("touchmove", onTouchMove, active);
    host.addEventListener("touchend", onTouchEnd, active);
    host.addEventListener("touchcancel", onTouchEnd, active);

    let printView: { width: number; height: number; viewport: number[] } | undefined;
    const beforePrint = () => {
      const area = bounds(canvas, 20);
      if (!area) return;
      printView = { width: canvas.getWidth(), height: canvas.getHeight(), viewport: canvas.viewportTransform ?? identity() };
      const scale = Math.min(1, 800 / area.width);
      canvas.setDimensions({ width: area.width * scale, height: area.height * scale });
      canvas.setViewportTransform([scale, 0, 0, scale, -area.left * scale, -area.top * scale]);
      canvas.renderAll();
    };
    const afterPrint = () => {
      if (!printView) return;
      canvas.setDimensions({ width: printView.width, height: printView.height });
      canvas.setViewportTransform(printView.viewport);
      canvas.renderAll();
      printView = undefined;
    };
    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    loadDrawing(canvas, incoming.current, () => {
      saved.current = incoming.current ?? JSON.stringify(canvas.toJSON());
      refit.current = false;
      setZoom(fitDrawing(canvas, !holder.dataset.mobile));
    });

    return () => {
      // 字打到一半就切走，也要存到
      const text = canvas.getActiveObject();
      if (isText(text) && text.isEditing) text.exitEditing();
      commit();
      observer.disconnect();
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      host.removeEventListener("touchstart", onTouchStart, active);
      host.removeEventListener("touchmove", onTouchMove, active);
      host.removeEventListener("touchend", onTouchEnd, active);
      host.removeEventListener("touchcancel", onTouchEnd, active);
      instance.current = null;
      canvas.dispose();
      // 圖片還在載入就離開的話，fabric 載完仍會來畫，那時畫布已經沒了
      canvas.clear = canvas.renderAll = () => canvas;
    };
  }, [holder, loadDrawing, publish, setTool]);

  useEffect(() => {
    const previous = incoming.current;
    incoming.current = initialData;
    const canvas = instance.current;
    if (!canvas || initialData === previous || initialData === saved.current) return;
    loadDrawing(canvas, initialData, () => {
      saved.current = initialData ?? JSON.stringify(canvas.toJSON());
      // 復原時畫面不要跳；只有整張圖都在畫面外才重新對準
      const area = bounds(canvas, 0);
      const [scale, , , , x, y] = canvas.viewportTransform ?? identity();
      const hidden = area && (area.left * scale + x > canvas.getWidth() || area.top * scale + y > canvas.getHeight() ||
        (area.left + area.width) * scale + x < 0 || (area.top + area.height) * scale + y < 0);
      if (hidden) setZoom(fitDrawing(canvas));
    });
  }, [initialData, loadDrawing]);

  useEffect(() => {
    const canvas = instance.current;
    if (!canvas) return;
    canvas.getSelectionElement().style.touchAction = previewOnly ? "pan-y" : "none";
  }, [previewOnly]);

  useEffect(() => {
    brush.current = { color: ink, width: brushSize, text: textSize };
    if (instance.current?.freeDrawingBrush) {
      instance.current.freeDrawingBrush.color = ink;
      instance.current.freeDrawingBrush.width = brushSize;
    }
  }, [ink, brushSize, textSize]);

  /** 選到的東西，連同圖形裡的字。 */
  const selection = (canvas: fabric.Canvas) => {
    const objects = canvas.getActiveObjects();
    const labels = objects.map((object) => labelOf(canvas.getObjects(), object)).filter((label) => label !== null);
    return [...new Set<fabric.Object>([...objects, ...labels])];
  };

  const deleteSelection = () => {
    const canvas = instance.current;
    if (!canvas || loading.current) return;
    const objects = selection(canvas);
    canvas.discardActiveObject();
    canvas.remove(...objects).requestRenderAll();
  };

  const bringToFront = () => {
    const canvas = instance.current;
    if (!canvas) return;
    selection(canvas).forEach((object) => canvas.bringToFront(object));
    canvas.fire("object:modified");
  };

  const paste = (canvas: fabric.Canvas, source: fabric.Object, dx: number, dy: number) => source.clone((copy: fabric.Object) => {
    if (canvas !== instance.current) return;
    setTool("select");
    canvas.discardActiveObject();
    copy.set({ left: (copy.left ?? 0) + dx, top: (copy.top ?? 0) + dy, evented: true, selectable: true });
    if (copy instanceof fabric.ActiveSelection) {
      copy.canvas = canvas;
      copy.forEachObject((object) => { canvas.add(object); });
      copy.setCoords();
    } else canvas.add(copy);
    canvas.setActiveObject(copy).requestRenderAll();
  });

  const duplicate = () => {
    const canvas = instance.current;
    const source = canvas?.getActiveObject();
    if (!canvas || !source || loading.current) return;
    if (source instanceof fabric.ActiveSelection) return paste(canvas, source, 24, 24);
    const objects = canvas.getObjects();
    const [scale, , , , x] = canvas.viewportTransform ?? identity();
    const others = objects.filter((object) => !isArrow(object) && object.type !== "path" && object.type !== "line").map(boxOf);
    const { dx, dy } = freeSpot(boxOf(source), others, (canvas.getWidth() - x) / scale);
    const label = labelOf(objects, source);
    paste(canvas, source, dx, dy);
    label?.clone((copy: fabric.IText) => {
      const texts = objects.filter(isText).map((object) => object.text ?? "");
      copy.set({ left: (copy.left ?? 0) + dx, top: (copy.top ?? 0) + dy, text: nextLabel(label.text ?? "", texts) });
      canvas.add(copy);
      canvas.requestRenderAll();
    });
  };

  const onCanvasKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const canvas = instance.current;
    if (!canvas || loading.current || event.target !== board.current) return;
    const key = event.key.toLowerCase();
    if (key === "delete" || key === "backspace") {
      if (!canvas.getActiveObjects().length) return;
      event.preventDefault();
      deleteSelection();
      return;
    }
    if (!(event.ctrlKey || event.metaKey)) {
      const object = canvas.getActiveObject();
      const step = event.shiftKey ? 10 : 2;
      const [dx, dy] = ({ arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] } as
        Record<string, [number, number]>)[key] ?? [0, 0];
      if (key === "escape") {
        setTool("select");
        canvas.discardActiveObject().requestRenderAll();
      } else if (object && (dx || dy)) {
        event.preventDefault();
        const apply = object instanceof fabric.ActiveSelection ? null : follow(canvas.getObjects(), object);
        object.set({ left: (object.left ?? 0) + dx, top: (object.top ?? 0) + dy });
        object.setCoords();
        apply?.();
        canvas.requestRenderAll();
        canvas.fire("object:modified");
      }
      return;
    }
    // Ctrl+Z / Ctrl+Y 交給整份教案共用的復原
    if (key === "d") {
      event.preventDefault();
      duplicate();
    } else if (key === "c" || key === "x") {
      const object = canvas.getActiveObject();
      if (!object) return;
      event.preventDefault();
      object.clone((copy: fabric.Object) => { clipboard.current = copy; });
      if (key === "x") deleteSelection();
    } else if (key === "v" && clipboard.current) {
      event.preventDefault();
      paste(canvas, clipboard.current, 18, 18);
    }
  };

  const changeZoom = (factor: number) => {
    const canvas = instance.current;
    if (!canvas) return;
    const next = Math.max(0.2, Math.min(4, canvas.getZoom() * factor));
    canvas.zoomToPoint({ x: canvas.getWidth() / 2, y: canvas.getHeight() / 2 }, next);
    setZoom(next);
  };

  const fit = () => {
    if (instance.current) setZoom(fitDrawing(instance.current));
  };

  const handleExportBlueprintGif = async () => {
    const canvas = instance.current;
    if (!canvas || isExportingGif || canvas.getObjects().length === 0) return;
    setIsExportingGif(true);
    try {
      const { exportBlueprintStepsGif } = await import("@/lib/export-gif");
      await exportBlueprintStepsGif(() => captureBlueprintStepSnapshots(canvas), "手繪藍圖步驟");
      toast({
        title: "已匯出藍圖步驟 GIF",
        description: "繪製步驟動畫已下載完成，可直接分享至群組。",
      });
    } catch (error) {
      toast({
        title: "匯出藍圖步驟 GIF 失敗",
        description: error instanceof Error ? error.message : "請稍後再試一次。",
        variant: "destructive",
      });
    } finally {
      setIsExportingGif(false);
    }
  };

  const addImage = async (file?: File) => {
    const canvas = instance.current;
    if (!file || !canvas) return;
    const budget = Math.min(145_000, getImageBudget?.() ?? 145_000);
    if (budget < 20_000) {
      toast({ title: "這份教案放不下更多圖片", description: "請先刪除藍圖或內文裡的一些圖片，再加入新的。", variant: "destructive" });
      return;
    }
    try {
      const { src } = await prepareClipboardImage(file, budget);
      fabric.Image.fromURL(src, (image) => {
        if (canvas !== instance.current) return;
        if (!image.width) {
          toast({ title: "無法加入圖片", description: "圖片載入失敗，請改用其他圖片檔案。", variant: "destructive" });
          return;
        }
        const viewport = canvas.viewportTransform ?? identity();
        const zoom = canvas.getZoom();
        image.scaleToWidth(Math.min(320 / zoom, image.width));
        image.set({
          left: (canvas.getWidth() / 2 - viewport[4]) / zoom,
          top: (canvas.getHeight() / 2 - viewport[5]) / zoom,
          originX: "center", originY: "center", lockScalingFlip: true,
        });
        setTool("select");
        canvas.add(image);
        canvas.setActiveObject(image).requestRenderAll();
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const limitKb = Math.round(budget / 1000);
      if (message.includes("compressed to fit") || message.includes("No room")) {
        toast({
          title: "圖片超過大小上限",
          description: `藍圖圖片需小於 ${limitKb} KB，系統無法自動壓縮至此大小，請先裁剪或縮小圖片後再試一次。`,
          variant: "destructive",
        });
        return;
      }
      toast({ title: "無法加入圖片", description: "請確認檔案格式為支援的圖片後再試一次。", variant: "destructive" });
    }
  };

  const restyle = (change: (object: fabric.Object) => void) => {
    const canvas = instance.current;
    if (!canvas || !canvas.getActiveObjects().length) return;
    selection(canvas).forEach(change);
    canvas.requestRenderAll();
    canvas.fire("object:modified");
  };
  const chooseColor = (next: string) => {
    setInk(next);
    restyle((object) => {
      if (isText(object)) object.set("fill", next);
      else if (object.type === "line" || object.type === "path") object.set("stroke", next);
      else if (object.type !== "image") object.set({ stroke: next, fill: next + "20" });
    });
  };
  const chooseWidth = (next: number) => {
    setBrushSize(next);
    restyle((object) => {
      if (isText(object) || object.type === "image") return;
      const ends = isArrow(object) ? arrowEnds(object) : null;
      object.set("strokeWidth", next);
      if (ends) moveArrow(object as fabric.Path, ...ends);
    });
  };
  const chooseTextSize = (next: number) => {
    setTextSize(next);
    restyle((object) => { if (isText(object)) object.set({ fontSize: next, scaleX: 1, scaleY: 1 }); });
  };

  const sizesForText = selected ? selected === "text" : tool === "text";
  const swatch = "flex size-9 items-center justify-center rounded-lg hover:bg-stone-100 dark:hover:bg-white/10 max-md:size-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-80 motion-reduce:transition-none";
  const styleItem: BarItem = {
    label: "顏色和粗細",
    content: <span className="size-5 rounded-full border border-black/15 dark:border-white/30" style={{ backgroundColor: ink }} />,
    panel: (close) => (
      <>
        <div className="flex">
          {palette.map(([value, name]) => (
            <button type="button" key={value} title={name} aria-label={name} aria-pressed={ink === value} className={swatch}
              onClick={() => { chooseColor(value); close(); }}>
              <span className={cn("size-6 rounded-full border border-black/15", ink === value && "outline outline-[3px] outline-orange-500")}
                style={{ backgroundColor: value }} />
            </button>
          ))}
        </div>
        <div className="mt-1 flex border-t border-stone-200/80 pt-1 dark:border-white/10">
          {sizesForText
            ? textSizes.map(([value, name]) => (
              <button type="button" key={value} title={name} aria-label={name} aria-pressed={textSize === value}
                className={cn(swatch, textSize === value && "bg-orange-500/15 text-orange-700 dark:text-orange-300")}
                onClick={() => { chooseTextSize(value); close(); }}>
                <b style={{ fontSize: value * 0.7, lineHeight: 1 }}>A</b>
              </button>
            ))
            : widths.map(([value, name]) => (
              <button type="button" key={value} title={name} aria-label={name} aria-pressed={brushSize === value}
                className={cn(swatch, brushSize === value && "bg-orange-500/15 text-orange-700 dark:text-orange-300")}
                onClick={() => { chooseWidth(value); close(); }}>
                <span className="w-5 rounded-full bg-current" style={{ height: value }} />
              </button>
            ))}
        </div>
      </>
    ),
  };
  const editSelectedText = () => {
    const object = instance.current?.getActiveObject();
    if (isShape(object)) editLabel.current(object!);
    else if (isText(object)) {
      if (board.current) typeInside(object, board.current);
      object.enterEditing();
      object.selectAll();
      instance.current?.requestRenderAll();
    }
  };
  const objectItems: BarItem[] = selected ? [
    ...(selected === "shape" || selected === "text" ? [{ label: "修改文字", icon: Type, run: editSelectedText }] : []),
    ...(selected === "image" ? [] : [styleItem]),
    { label: "複製一個", icon: CopyPlus, run: duplicate },
    { label: "移到最上層", icon: BringToFront, run: bringToFront },
    { label: "刪除", icon: Trash2, danger: true, run: deleteSelection },
  ] : [];
  const toolItems: BarItem[] = [
    ...drawTools.map(([value, label, icon]) => ({ label, icon, active: tool === value, run: () => setTool(value) })),
    {
      label: "更多繪圖工具", icon: Ellipsis, active: moreTools.some(([value]) => value === tool),
      menu: [
        ...moreTools.map(([value, label, icon]) => ({ label, icon, active: tool === value, run: () => setTool(value) })),
        { label: "加入圖片", icon: ImageIcon, run: () => fileInput.current?.click() },
      ],
    },
  ];
  const iconButton = "h-8 w-8 shrink-0 rounded-md max-md:h-11 max-md:w-11";
  const hint = hints[tool];

  return (
    <div ref={slot} className="w-full">
      {createPortal(
        <div data-drawing={full ? "fullscreen" : "inline"} data-zoomable-container="true" className={cn("flex w-full flex-col bg-card",
          full ? "h-full" : "rounded-xl border", previewOnly && "overflow-hidden")}>
          <input ref={fileInput} type="file" accept="image/*" hidden
            onChange={(event) => { void addImage(event.target.files?.[0]); event.target.value = ""; }} />

          {full && (
            <div className="flex shrink-0 items-center border-b px-1 pt-[env(safe-area-inset-top)]">
              <Button variant="ghost" size="icon" className={iconButton} aria-label="復原藍圖"
                disabled={!history.canUndoDrawing} onClick={history.undo}><Undo2 className="size-5" /></Button>
              <Button variant="ghost" size="icon" className={iconButton} aria-label="重做藍圖"
                disabled={!history.canRedoDrawing} onClick={history.redo}><Redo2 className="size-5" /></Button>
              <b className="flex-1 text-center text-sm">手繪藍圖</b>
              <Button
                variant="ghost"
                size="icon"
                className="no-print h-11 w-11 shrink-0 rounded-md"
                aria-label={isExportingGif ? "正在匯出步驟 GIF" : "匯出步驟 GIF"}
                title="匯出步驟 GIF"
                disabled={objectCount === 0 || isExportingGif}
                onClick={() => void handleExportBlueprintGif()}
              >
                <Film className="size-5" aria-hidden="true" />
              </Button>
              <Button variant="ghost" className="h-11 gap-1 px-3 text-orange-700 dark:text-orange-300" onClick={() => {
                instance.current?.discardActiveObject();
                setTool("select");
                setFullscreen(false);
              }}><Check className="size-5" />完成</Button>
            </div>
          )}

          {!mobile && (
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b p-1.5">
              <ContextBar label="手繪工具" items={selected ? toolItems : [...toolItems, { ...styleItem, gap: true }]} />
              <div className="flex items-center gap-1.5">
                {selected && <ContextBar label="選取物件的工具" items={objectItems} />}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="no-print h-11 md:h-8 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-medium text-stone-700 hover:bg-stone-200/70 dark:text-stone-200 dark:hover:bg-white/10"
                  aria-label={isExportingGif ? "正在匯出藍圖步驟 GIF" : "匯出步驟 GIF"}
                  title="將目前藍圖逐步繪製過程匯出為動畫 GIF"
                  disabled={objectCount === 0 || isExportingGif}
                  onClick={() => void handleExportBlueprintGif()}
                >
                  <Film className="size-4 shrink-0" aria-hidden="true" />
                  <span>{isExportingGif ? "產生中…" : "匯出步驟 GIF"}</span>
                </Button>
              </div>
            </div>
          )}

          <div className={cn("relative", full && "min-h-0 flex-1")}>
            <div ref={board} role="region" tabIndex={previewOnly ? -1 : 0} aria-label={previewOnly ? "手繪藍圖預覽" : "手繪藍圖畫布"} aria-describedby={summaryId} onKeyDown={onCanvasKeys}
              style={{ "--drawing-height": height + "px" } as React.CSSProperties}
              onBlur={(event) => {
                if (event.currentTarget.contains(event.relatedTarget)) return;
                const target = instance.current?.getActiveObject();
                if (isText(target) && target.isEditing) target.exitEditing();
              }}
              className={cn("relative w-full overflow-clip",
                previewOnly && "pointer-events-none",
                !previewOnly && "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
                darkPaper ? "bg-[#14191C]" : "bg-white", full ? "h-full" : mobile ? "h-60" : "h-[var(--drawing-height)] rounded-b-xl")}>
              <p id={summaryId} className="sr-only">{canvasSummary}</p>
              <canvas ref={canvasElement} aria-hidden="true" />
            </div>
            {hint && !previewOnly && (
              <span className="pointer-events-none absolute inset-x-3 top-3 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-md bg-stone-900/85 px-2.5 py-1 text-center text-xs leading-snug text-white">
                {hint}
              </span>
            )}
            {previewOnly && (
              <button type="button" aria-label="編輯藍圖" onClick={() => setFullscreen(true)}
                className="flex h-11 w-full items-center justify-center gap-1.5 border-t bg-card text-sm font-medium active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-opacity duration-150 active:opacity-80 motion-reduce:transition-none">
                <Pencil className="size-4" aria-hidden="true" />編輯藍圖
              </button>
            )}
            {!previewOnly && (
              <div role="group" aria-label="畫布縮放" className="absolute bottom-3 right-3 flex items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-sm">
                {!mobile && (
                  <>
                    <Button variant="ghost" size="icon" className={iconButton} aria-label="縮小畫布" title="縮小畫布"
                      disabled={zoom <= 0.2} onClick={() => changeZoom(1 / 1.2)}><Minus className="h-4 w-4" /></Button>
                    <span className="min-w-9 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
                    <Button variant="ghost" size="icon" className={iconButton} aria-label="放大畫布" title="放大畫布"
                      disabled={zoom >= 4} onClick={() => changeZoom(1.2)}><Plus className="h-4 w-4" /></Button>
                  </>
                )}
                <Button variant="ghost" size="icon" className={iconButton} aria-label="顯示全部內容" title="顯示全部內容"
                  onClick={fit}><Focus className="h-4 w-4" /></Button>
              </div>
            )}
          </div>

          {full && (
            <div className="shrink-0 border-t px-1.5 pb-[env(safe-area-inset-bottom)]">
              {/* 這一排固定留著：選取時才長出來的話，畫布會被擠小、圖會跳一下 */}
              <ContextBar label="選取物件的工具" className="h-12 justify-around" items={selected ? objectItems : [styleItem]} />
              <ContextBar label="手繪工具" className="h-12 justify-between border-t" items={toolItems} />
            </div>
          )}
        </div>,
        holder,
      )}
    </div>
  );
}
