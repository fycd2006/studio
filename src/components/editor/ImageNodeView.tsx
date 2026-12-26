"use client";

import React, { useReducer, useRef, useState } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import {
  AlignCenter, AlignLeft, AlignRight, Ellipsis, ImageUp, Layers2, MessageSquareText, Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ContextBar, type BarItem } from "./ContextBar";
import { RoundCornerIcon } from "./icons";
import { openEditorDialog, OPEN_IMAGE } from "./docs-behavior";
import { Floating } from "./Floating";

const WIDTH_PRESETS = ["25%", "50%", "75%", "100%"] as const;
const ALIGNMENTS = [["left", "圖片靠左", AlignLeft], ["center", "圖片置中", AlignCenter], ["right", "圖片靠右", AlignRight]] as const;
const CORNERS = [
  ["左上角", -1, "-left-[22px] -top-[22px] cursor-nwse-resize"], ["右上角", 1, "-right-[22px] -top-[22px] cursor-nesw-resize"],
  ["左下角", -1, "-bottom-[22px] -left-[22px] cursor-nesw-resize"], ["右下角", 1, "-bottom-[22px] -right-[22px] cursor-nwse-resize"],
] as const;

export function ImageNodeView({
  node,
  selected,
  editor,
  getPos,
  updateAttributes,
  deleteNode,
}: NodeViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [draftWidth, setDraftWidth] = useState<string | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [, onLoaded] = useReducer((count: number) => count + 1, 0); // 有了高度，工具列要重新找位置
  const isEditable = editor.isEditable;

  const src = String(node.attrs.src || "");
  const alt = String(node.attrs.alt || "");
  const title = node.attrs.title ? String(node.attrs.title) : undefined;
  const width = node.attrs.width ? String(node.attrs.width) : "75%";
  const align = (node.attrs.align as "left" | "center" | "right") || "center";
  const rounded = node.attrs.rounded !== false;
  const shadow = Boolean(node.attrs.shadow ?? false);

  const wrapperAlignClass =
    align === "left"
      ? "mr-auto ml-0"
      : align === "right"
        ? "ml-auto mr-0"
        : "mx-auto";

  const selectThisImage = () => {
    if (!isEditable) return;
    if (typeof getPos === "function") {
      const pos = getPos();
      if (typeof pos === "number") {
        const isMobileViewport = typeof window !== "undefined" && window.innerWidth < 768;
        if (isMobileViewport) {
          if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          editor.commands.setNodeSelection(pos);
        } else {
          editor.chain().focus().setNodeSelection(pos).run();
        }
      }
    }
  };

  const startResize = (event: React.PointerEvent<HTMLDivElement>, direction: -1 | 1) => {
    if (!isEditable) return;
    event.preventDefault();
    event.stopPropagation();

    const el = containerRef.current;
    const proseRoot = editor.view.dom;
    if (!el || !proseRoot) return;

    const handle = event.currentTarget;
    const startX = event.clientX;
    // 頁面縮放時，滑鼠移動的距離要換算回內文的 px
    const scale = el.getBoundingClientRect().width / el.offsetWidth || 1;
    const startWidth = el.offsetWidth;
    let result: string | null = null;
    const rootStyle = getComputedStyle(proseRoot);
    const maxPx =
      proseRoot.clientWidth -
      parseFloat(rootStyle.paddingLeft || "0") -
      parseFloat(rootStyle.paddingRight || "0");

    handle.setPointerCapture(event.pointerId);

    const onMove = (moveEvent: PointerEvent) => {
      // 置中的圖兩邊一起變寬，要乘 2 圖角才會跟著手指
      const delta = ((moveEvent.clientX - startX) * direction * (align === "center" ? 2 : 1)) / scale;
      const nextPx = Math.round(Math.min(Math.max(64, startWidth + delta), Math.max(120, maxPx)));
      // 靠近常用比例時吸過去；存成百分比，換螢幕大小也一樣
      const percent = Math.round((nextPx / maxPx) * 100);
      const preset = [25, 50, 75, 100].find((value) => Math.abs(value - percent) < 2);
      result = preset ? `${preset}%` : `${nextPx}px`;
      setDraftWidth(result);
    };

    const onEnd = () => {
      handle.removeEventListener("pointermove", onMove);
      setDraftWidth(null);
      // 放開才寫入，一次拖曳只算一步，復原一次就回到原本大小
      if (result) updateAttributes({ width: result });
    };

    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("lostpointercapture", onEnd, { once: true });
  };

  const alignment = ALIGNMENTS.find(([value]) => value === align) ?? ALIGNMENTS[1];
  // 拖曳出來的寬度是 px，換算成比例給使用者看
  const shownWidth = () => {
    const current = draftWidth ?? width;
    if (current.endsWith("%")) return current;
    const root = getComputedStyle(editor.view.dom);
    const room = editor.view.dom.clientWidth - parseFloat(root.paddingLeft || "0") - parseFloat(root.paddingRight || "0");
    return `${Math.min(100, Math.round((parseFloat(current) / room) * 100))}%`;
  };
  const tools: BarItem[] = selected && isEditable ? [
    {
      label: "圖片大小", content: shownWidth(),
      menu: WIDTH_PRESETS.map((preset) => ({
        label: `圖片寬度 ${preset}`, content: preset, active: width === preset, run: () => updateAttributes({ width: preset }),
      })),
    },
    {
      label: "圖片對齊", icon: alignment[2],
      menu: ALIGNMENTS.map(([value, label, icon]) => ({ label, icon, active: align === value, run: () => updateAttributes({ align: value }) })),
    },
    { label: "替換圖片", icon: ImageUp, gap: true, run: () => openEditorDialog(editor, OPEN_IMAGE) },
    { label: "圖片說明", icon: MessageSquareText, active: noteOpen, run: () => setNoteOpen((value) => !value) },
    {
      label: "更多圖片功能", icon: Ellipsis,
      menu: [
        { label: "圓角", icon: RoundCornerIcon, active: rounded, run: () => updateAttributes({ rounded: !rounded }) },
        { label: "陰影", icon: Layers2, active: shadow, run: () => updateAttributes({ shadow: !shadow }) },
      ],
    },
    { label: "刪除圖片", icon: Trash2, danger: true, run: () => deleteNode() },
  ] : [];

  return (
    <NodeViewWrapper className="my-3 select-none" data-drag-handle>
      <div
        ref={containerRef}
        style={{ width: draftWidth ?? width, maxWidth: "100%" }}
        onClick={selectThisImage}
        className={cn(
          "group/img relative block scroll-mb-28 scroll-mt-44 transition-shadow",
          wrapperAlignClass,
          selected && isEditable && "rounded-lg ring-2 ring-orange-500/60 ring-offset-2 ring-offset-background",
        )}
      >
        <img
          src={src}
          alt={alt}
          title={title}
          draggable={false}
          // 剛插入的圖常常有一半在畫面外，捲到看得見，上面才放得下工具列
          onLoad={() => {
            if (!selected || !isEditable) return;
            containerRef.current?.scrollIntoView({ block: "nearest" });
            onLoaded();
          }}
          className={cn(
            "block h-auto w-full object-contain",
            rounded ? "rounded-lg" : "rounded-none",
            shadow && "shadow-lg",
            isEditable && "cursor-pointer",
          )}
        />

        {isEditable && selected && (
          <>
            {/* 看到的圓點小，能按的範圍有 44px；touch-none 避免手機把拖曳當成捲動 */}
            {CORNERS.map(([name, direction, position]) => (
              <div
                key={name}
                role="separator"
                aria-label={`從${name}調整圖片大小`}
                onPointerDown={(event) => startResize(event, direction)}
                className={cn("absolute z-20 flex size-11 touch-none items-center justify-center", position)}
              >
                <span className="size-4 rounded-full border-[3px] border-orange-500 bg-white shadow" />
              </div>
            ))}

            <Floating
              toolbar="center"
              getRect={() => containerRef.current?.getBoundingClientRect() ?? null}
              contentEditable={false}
              onClick={(event) => event.stopPropagation()}
              className="p-1"
            >
              {noteOpen && (
                <label className="block px-1 pb-1.5 pt-0.5 text-xs text-muted-foreground">
                  圖片說明（匯出 Word 時會一起帶出）
                  <input
                    autoFocus
                    defaultValue={alt}
                    onMouseDown={(event) => event.stopPropagation()}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === "Escape") event.currentTarget.value = alt;
                      if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
                    }}
                    onBlur={(event) => {
                      const next = event.currentTarget.value.trim();
                      if (next !== alt) updateAttributes({ alt: next });
                      setNoteOpen(false);
                    }}
                    className="mt-1 block h-9 w-full rounded-lg border border-stone-300 bg-transparent px-2.5 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:border-orange-500 md:text-sm dark:border-white/20 max-md:h-11"
                  />
                </label>
              )}
              <ContextBar label="圖片工具" items={tools} />
            </Floating>
          </>
        )}
      </div>
    </NodeViewWrapper>
  );
}
