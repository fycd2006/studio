"use client";

import React, { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  AlertCircle,
  CheckSquare,
  ChevronLeft,
  Image as ImageIcon,
  Link as LinkIcon,
  Minus,
  Quote,
  Table2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { maxEmbeddedImageBytes, prepareClipboardImage, utf8Length } from "@/lib/editor-image";
import { TABLE_PRESETS } from "./mobile-editor-constants";

type InsertView = "main" | "image" | "link" | "table";

interface MobileInsertSheetProps {
  editor: Editor | null;
  open: boolean;
  getPasteBudget: (editor: Editor | null) => number;
  onClose: () => void;
}

export function MobileInsertSheet({
  editor,
  open,
  getPasteBudget,
  onClose,
}: MobileInsertSheetProps) {
  const { toast } = useToast();
  const [view, setView] = useState<InsertView>("main");
  const [url, setUrl] = useState("");
  const [linkText, setLinkText] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setView("main");
      setUrl("");
      setLinkText("");
    }
  }, [open]);

  if (!open) return null;

  const requireEditor = (): Editor | null => {
    if (!editor || editor.isDestroyed || !editor.isEditable) {
      toast({
        title: "請先點選要插入的段落",
        description: "點擊欲編輯的文字欄位後，再使用插入功能。",
      });
      onClose();
      return null;
    }
    return editor;
  };

  const handleImageFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    const target = requireEditor();
    if (!file || !target) return;

    setIsUploading(true);
    try {
      const budget = getPasteBudget(target);
      const compressed = await prepareClipboardImage(
        file,
        Math.min(maxEmbeddedImageBytes, Math.max(0, budget - 512)),
      );
      if (utf8Length(compressed.src) > budget) {
        throw new Error("Exceeds document size");
      }
      target.commands.setImage({
        src: compressed.src,
        alt: file.name || "圖片",
        width: "75%",
        align: "center",
      } as never);
      onClose();
    } catch {
      toast({
        title: "無法插入圖片",
        description: "圖片大小超過文件剩餘容量，請壓縮後再試。",
        variant: "destructive",
      });
    } finally {
      setIsUploading(false);
    }
  };

  const handleInsertImageUrl = (event: React.FormEvent) => {
    event.preventDefault();
    const target = requireEditor();
    if (!target) return;
    try {
      const resolved = new URL(url.trim(), window.location.href);
      if (!["https:", "http:"].includes(resolved.protocol)) return;
      target.commands.setImage({
        src: resolved.href,
        alt: "",
        width: "75%",
        align: "center",
      } as never);
      onClose();
    } catch {
      toast({ title: "網址格式不正確", variant: "destructive" });
    }
  };

  const handleInsertLink = (event: React.FormEvent) => {
    event.preventDefault();
    const target = requireEditor();
    if (!target) return;
    try {
      const resolved = new URL(url.trim(), window.location.href);
      if (!["https:", "http:", "mailto:"].includes(resolved.protocol)) return;
      if (linkText.trim()) {
        target.commands.insertContent({
          type: "text",
          text: linkText.trim(),
          marks: [{ type: "link", attrs: { href: resolved.href } }],
        });
      } else {
        target.chain().extendMarkRange("link").setLink({ href: resolved.href }).run();
      }
      onClose();
    } catch {
      toast({ title: "網址格式不正確", variant: "destructive" });
    }
  };

  const runAndClose = (fn: (target: Editor) => void) => {
    const target = requireEditor();
    if (!target) return;
    fn(target);
    onClose();
  };

  const title =
    view === "image"
      ? "插入圖片"
      : view === "link"
        ? "插入連結"
        : view === "table"
          ? "插入表格"
          : "插入";

  return (
    <>
      <button
        type="button"
        aria-label="關閉插入選單"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/25 md:hidden"
      />
      <section
        data-editor-format-control=""
        data-mobile-sheet-open="true"
        data-testid="mobile-insert-sheet"
        aria-label="插入面板"
        style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[68dvh] flex-col rounded-t-[28px] border-t border-stone-200/90 bg-[#F4F1EC] text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.2)] animate-in slide-in-from-bottom duration-200 dark:border-white/15 dark:bg-[#14191C] dark:shadow-[0_-14px_44px_rgba(0,0,0,0.6)] md:hidden"
      >
        <div className="shrink-0 px-4 pb-2 pt-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-400/50 dark:bg-white/25" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {view !== "main" && (
                <button
                  type="button"
                  aria-label="返回插入選單"
                  onClick={() => {
                    setView("main");
                    setUrl("");
                    setLinkText("");
                  }}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full text-foreground hover:bg-stone-200/70 dark:hover:bg-white/10"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              <h2 className="pl-1 text-base font-semibold tracking-tight">{title}</h2>
            </div>
            <button
              type="button"
              aria-label="關閉插入面板"
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-stone-200/70 hover:text-foreground dark:hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 pb-2 pt-1">
          {view === "main" && (
            <div className="space-y-1.5">
              {(
                [
                  {
                    label: "圖片",
                    desc: "從相簿上傳或貼上圖片網址",
                    icon: ImageIcon,
                    onClick: () => {
                      if (!requireEditor()) return;
                      setView("image");
                    },
                  },
                  {
                    label: "連結",
                    desc: "加入網頁或郵件超連結",
                    icon: LinkIcon,
                    onClick: () => {
                      if (!requireEditor()) return;
                      setView("link");
                    },
                  },
                  {
                    label: "表格",
                    desc: "選擇列數與欄數快速插入",
                    icon: Table2,
                    onClick: () => {
                      if (!requireEditor()) return;
                      setView("table");
                    },
                  },
                  {
                    label: "核取清單",
                    desc: "可勾選的待辦與檢核項目",
                    icon: CheckSquare,
                    onClick: () => runAndClose((t) => t.commands.toggleTaskList()),
                  },
                  {
                    label: "重點提醒框",
                    desc: "突顯關主提示或安全須知",
                    icon: AlertCircle,
                    onClick: () => runAndClose((t) => t.commands.toggleCallout({ tone: "tip" })),
                  },
                  {
                    label: "引言區塊",
                    desc: "標示台詞、規則或引用文字",
                    icon: Quote,
                    onClick: () => runAndClose((t) => t.commands.toggleBlockquote()),
                  },
                  {
                    label: "分隔線",
                    desc: "區隔不同活動段落",
                    icon: Minus,
                    onClick: () => runAndClose((t) => t.commands.setHorizontalRule()),
                  },
                ] as const
              ).map(({ label, desc, icon: Icon, onClick }) => (
                <button
                  key={label}
                  type="button"
                  onClick={onClick}
                  className="flex min-h-[52px] w-full items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-white px-3.5 py-2.5 text-left transition-colors active:scale-[0.99] dark:border-white/10 dark:bg-[#0B1012]"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600 dark:bg-amber-400/15 dark:text-amber-300">
                    <Icon className="h-4.5 w-4.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{label}</p>
                    <p className="truncate text-xs text-muted-foreground">{desc}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {view === "image" && (
            <div className="space-y-4 py-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleImageFileSelect(e)}
              />
              <Button
                type="button"
                variant="outline"
                disabled={isUploading}
                onClick={() => fileInputRef.current?.click()}
                className="h-12 w-full gap-2 rounded-full border-dashed border-orange-500/50 bg-orange-500/5 text-sm font-medium text-orange-700 hover:bg-orange-500/10 dark:text-amber-300"
              >
                <Upload className="h-4 w-4" />
                {isUploading ? "正在壓縮處理圖片…" : "從裝置選擇圖片上傳"}
              </Button>

              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                或貼上圖片網址
                <span className="h-px flex-1 bg-border" />
              </div>

              <form onSubmit={handleInsertImageUrl} className="space-y-3">
                <Input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com/photo.jpg"
                  className="h-11 rounded-full bg-white px-4 text-base dark:bg-[#0B1012]"
                />
                <Button
                  type="submit"
                  className="h-11 w-full rounded-full bg-orange-600 text-sm font-semibold text-white hover:bg-orange-700 dark:bg-amber-400 dark:text-[#0B1012] dark:hover:bg-amber-300"
                >
                  插入圖片
                </Button>
              </form>
            </div>
          )}

          {view === "link" && (
            <form onSubmit={handleInsertLink} className="space-y-3 py-1">
              <Input
                type="url"
                required
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://"
                className="h-11 rounded-full bg-white px-4 text-base dark:bg-[#0B1012]"
              />
              <Input
                type="text"
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder="顯示文字（選填）"
                className="h-11 rounded-full bg-white px-4 text-base dark:bg-[#0B1012]"
              />
              <Button
                type="submit"
                className="h-11 w-full rounded-full bg-orange-600 text-sm font-semibold text-white hover:bg-orange-700 dark:bg-amber-400 dark:text-[#0B1012] dark:hover:bg-amber-300"
              >
                插入連結
              </Button>
            </form>
          )}

          {view === "table" && (
            <div className="grid grid-cols-2 gap-2.5 py-1">
              {TABLE_PRESETS.map(([rows, cols]) => (
                <button
                  key={`${rows}x${cols}`}
                  type="button"
                  onClick={() =>
                    runAndClose((t) =>
                      t.commands.insertTable({ rows, cols, withHeaderRow: false }),
                    )
                  }
                  className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-stone-200/80 bg-white font-mono text-sm font-semibold text-foreground transition-colors active:scale-95 dark:border-white/10 dark:bg-[#0B1012]"
                >
                  <Table2 className="h-4 w-4 text-orange-500" />
                  <span>
                    {rows} × {cols}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
