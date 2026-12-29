"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { openEditorDialog, OPEN_IMAGE } from "./docs-behavior";
import { insertTableTemplate } from "./TableTools";
import {
  AlertCircle,
  CheckSquare,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  Table as TableIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface SlashCommandItem {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  icon: React.ElementType;
  run: (editor: Editor, range: { from: number; to: number }) => void;
}

const SLASH_ITEMS: SlashCommandItem[] = [
  {
    id: "h1",
    label: "標題 1",
    description: "主要章節標題",
    keywords: ["h1", "heading", "title", "標題", "大標題"],
    icon: Heading1,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 1 }).run();
    },
  },
  {
    id: "h2",
    label: "標題 2",
    description: "段落子標題",
    keywords: ["h2", "heading", "subtitle", "標題", "次標題"],
    icon: Heading2,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 2 }).run();
    },
  },
  {
    id: "h3",
    label: "標題 3",
    description: "細項分類標題",
    keywords: ["h3", "heading", "標題", "小標題"],
    icon: Heading3,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHeading({ level: 3 }).run();
    },
  },
  {
    id: "bullet",
    label: "項目符號",
    description: "一般條列重點",
    keywords: ["ul", "bullet", "list", "清單", "項目"],
    icon: List,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBulletList().run();
    },
  },
  {
    id: "ordered",
    label: "編號清單",
    description: "依序步驟 1, 2, 3",
    keywords: ["ol", "ordered", "number", "編號", "步驟"],
    icon: ListOrdered,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleOrderedList().run();
    },
  },
  {
    id: "task",
    label: "核取清單",
    description: "可勾選檢核項目",
    keywords: ["todo", "task", "check", "checklist", "待辦", "核取", "勾選"],
    icon: CheckSquare,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleTaskList().run();
    },
  },
  {
    id: "callout",
    label: "重點提醒框",
    description: "突顯注意事項或關主提示",
    keywords: ["callout", "tip", "note", "alert", "提醒", "注意", "重點"],
    icon: AlertCircle,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleCallout({ tone: "tip" }).run();
    },
  },
  {
    id: "quote",
    label: "引言區塊",
    description: "台詞、規則說明或引用",
    keywords: ["quote", "blockquote", "引言", "台詞"],
    icon: Quote,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).toggleBlockquote().run();
    },
  },
  {
    id: "table",
    label: "表格 3 × 3",
    description: "流程時間分配或角色對照",
    keywords: ["table", "grid", "表格"],
    icon: TableIcon,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).insertTable({ rows: 3, cols: 3, withHeaderRow: false }).run();
    },
  },
  {
    id: "table-flow",
    label: "流程表",
    description: "時間、內容、帶領人、備註",
    keywords: ["table", "flow", "schedule", "表格", "流程", "時間"],
    icon: TableIcon,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).run();
      insertTableTemplate(editor, "flow");
    },
  },
  {
    id: "table-job",
    label: "分工表",
    description: "工作、負責人、需要道具、完成",
    keywords: ["table", "job", "表格", "分工", "負責"],
    icon: TableIcon,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).run();
      insertTableTemplate(editor, "job");
    },
  },
  {
    id: "divider",
    label: "分隔線",
    description: "區隔不同階段或橋段",
    keywords: ["hr", "divider", "line", "分隔線"],
    icon: Minus,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).setHorizontalRule().run();
    },
  },
  {
    id: "image",
    label: "插入圖片",
    description: "從裝置上傳圖片或貼上網址",
    keywords: ["img", "image", "photo", "圖片", "照片"],
    icon: ImageIcon,
    run: (editor, range) => {
      editor.chain().focus().deleteRange(range).run();
      openEditorDialog(editor, OPEN_IMAGE);
    },
  },
];

/** 只在行首或空白後面觸發，「活動/遊戲」「2027/1/25」「name@site」都不算。 */
function extractSlashTrigger(textBefore: string): { query: string; triggerLen: number } | null {
  const match = /(?:^|\s)([/／@＠]([^\s/／@＠]*))$/.exec(textBefore);
  return match ? { query: match[2], triggerLen: match[1].length } : null;
}

interface SlashState {
  query: string;
  range: { from: number; to: number };
  top: number;
  left: number;
  maxHeight: number;
}

export function SlashCommandMenu({ editor }: { editor: Editor | null }) {
  const [slash, setSlash] = useState<SlashState | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  /** 按過 Esc 的那個觸發字元位置，離開之前不再跳出來。 */
  const dismissedRef = useRef<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const filteredItems = useMemo(() => {
    if (!slash) return [];
    const q = slash.query.trim().toLowerCase();
    if (!q) return SLASH_ITEMS;
    return SLASH_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.some((kw) => kw.toLowerCase().includes(q)),
    );
  }, [slash]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [slash?.query]);

  useEffect(() => {
    if (!slash) return;
    menuRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex, slash]);

  useEffect(() => {
    if (!editor) return;

    const evaluate = () => {
      const domFocused =
        typeof document !== "undefined" &&
        document.activeElement &&
        editor.view.dom.contains(document.activeElement);
      if (!editor.isEditable || (!editor.isFocused && !editor.view.hasFocus() && !domFocused)) {
        setSlash(null);
        return;
      }

      const { selection } = editor.state;
      if (!selection.empty) {
        setSlash(null);
        return;
      }

      const { $from } = selection;
      if ($from.parent.type.name === "codeBlock") {
        setSlash(null);
        return;
      }

      const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\ufffc", "\ufffc");
      const parsed = extractSlashTrigger(textBefore);
      if (!parsed) {
        dismissedRef.current = null;
        setSlash(null);
        return;
      }

      const from = $from.pos - parsed.triggerLen;
      const to = $from.pos;
      if (dismissedRef.current === from) {
        setSlash(null);
        return;
      }

      try {
        const coords = editor.view.coordsAtPos($from.pos);
        const vv = window.visualViewport;
        const vvTop = vv?.offsetTop ?? 0;
        const vvHeight = vv?.height ?? window.innerHeight;
        const gap = 8;
        const margin = 12;
        const preferredHeight = 288;
        const viewportLeft = vv?.offsetLeft ?? 0;
        const viewportWidth = vv?.width ?? window.innerWidth;
        const minTop = vvTop + margin;
        const maxBottom = vvTop + vvHeight - margin;
        const spaceBelow = Math.max(0, maxBottom - coords.bottom - gap);
        const spaceAbove = Math.max(0, coords.top - minTop - gap);
        const placeBelow = spaceBelow >= preferredHeight || spaceBelow >= spaceAbove;
        const maxHeight = Math.max(
          1,
          Math.floor(Math.min(
            preferredHeight,
            placeBelow ? spaceBelow : spaceAbove,
            Math.max(1, maxBottom - minTop),
          )),
        );
        const top = Math.round(
          Math.max(
            minTop,
            Math.min(
              maxBottom - maxHeight,
              placeBelow ? coords.bottom + gap : coords.top - gap - maxHeight,
            ),
          ),
        );
        const left = Math.round(
          Math.max(
            viewportLeft + margin,
            Math.min(viewportLeft + viewportWidth - 256 - margin, coords.left),
          ),
        );
        setSlash((prev) => {
          if (
            prev &&
            prev.query === parsed.query &&
            prev.range.from === from &&
            prev.range.to === to &&
            prev.top === top &&
            prev.left === left &&
            prev.maxHeight === maxHeight
          ) {
            return prev;
          }
          return { query: parsed.query, range: { from, to }, top, left, maxHeight };
        });
      } catch {
        setSlash(null);
      }
    };

    const onBlur = ({ event }: { event: FocusEvent }) => {
      const next = event?.relatedTarget as Node | null;
      if (next instanceof Element && next.closest("[data-editor-floating]")) return;
      dismissedRef.current = null;
      window.setTimeout(() => {
        // 這段時間內可能已經離開頁面
        if (editor.isDestroyed) return;
        const active = document.activeElement;
        // 馬上又點回來時，不要關掉剛打開的選單
        if (active && editor.view.dom.contains(active)) return;
        if (active instanceof Element && active.closest("[data-editor-floating]")) return;
        setSlash(null);
      }, 120);
    };

    // 只有打字才會打開；點到既有的「/」不會。打開之後移動游標才需要重算。
    const onSelection = () => {
      if (menuRef.current) evaluate();
    };
    const viewport = window.visualViewport;
    editor.on("update", evaluate);
    editor.on("selectionUpdate", onSelection);
    editor.on("blur", onBlur);
    window.addEventListener("scroll", onSelection, true);
    window.addEventListener("resize", onSelection);
    viewport?.addEventListener("resize", onSelection);
    viewport?.addEventListener("scroll", onSelection);

    return () => {
      editor.off("update", evaluate);
      editor.off("selectionUpdate", onSelection);
      editor.off("blur", onBlur);
      window.removeEventListener("scroll", onSelection, true);
      window.removeEventListener("resize", onSelection);
      viewport?.removeEventListener("resize", onSelection);
      viewport?.removeEventListener("scroll", onSelection);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor || !slash) return;
    const dom = editor.view.dom;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229 || editor.view.composing) return;
      if (!filteredItems.length) {
        // 沒有符合的項目時選單沒有顯示，按鍵照平常處理
        return;
      }

      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((prev) => (prev + 1) % filteredItems.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        setSelectedIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
      } else if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        const item = filteredItems[selectedIndex] ?? filteredItems[0];
        if (item) {
          item.run(editor, slash.range);
          setSlash(null);
        }
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismissedRef.current = slash.range.from;
        setSlash(null);
      }
    };

    dom.addEventListener("keydown", handleKeyDown, { capture: true });
    return () => {
      dom.removeEventListener("keydown", handleKeyDown, { capture: true });
    };
  }, [editor, slash, filteredItems, selectedIndex]);

  if (!editor || !slash || filteredItems.length === 0 || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div
      ref={menuRef}
      data-editor-floating
      data-editor-format-control=""
      role="listbox"
      aria-label="插入區塊指令"
      style={{
  top: slash.top,
  left: slash.left,
  maxHeight: slash.maxHeight,
  maxWidth: Math.max(1, (window.visualViewport?.width ?? window.innerWidth) - 24),
}}
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      className="fixed z-[120] w-64 overflow-y-auto overscroll-contain rounded-xl border border-stone-200/80 bg-white/95 p-1.5 shadow-xl backdrop-blur-xl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-safe:ease-camp-enter motion-reduce:animate-none dark:border-white/15 dark:bg-[#14191C]/95"
    >
      <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
        插入區塊
      </div>
      <div className="space-y-0.5">
        {filteredItems.map((item, idx) => {
          const Icon = item.icon;
          const active = idx === selectedIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="option"
              aria-selected={active}
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={() => {
                item.run(editor, slash.range);
                setSlash(null);
              }}
              className={cn(
                "flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80",
                active
                  ? "bg-orange-500/10 text-orange-700 dark:text-orange-300"
                  : "text-foreground hover:bg-stone-100 dark:hover:bg-white/5",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-md border",
                  active
                    ? "border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-400"
                    : "border-stone-200/80 bg-stone-50 text-muted-foreground dark:border-white/10 dark:bg-white/5",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{item.label}</p>
                <p className="truncate text-xs text-muted-foreground">{item.description}</p>
              </div>
            </button>
          );
        })}
      </div>
    </div>,
    document.body,
  );
}
