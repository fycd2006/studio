"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { TextStyleKit } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { TableKit } from "@tiptap/extension-table";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { closeHistory } from "@tiptap/pm/history";
import { Slice } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import { createDocument, type Editor } from "@tiptap/core";
import { Upload } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cleanPastedHtml } from "@/lib/editor-paste";
import { maxEmbeddedImageBytes, prepareClipboardImage, utf8Length } from "@/lib/editor-image";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useActiveEditor } from "./editor/editor-context";
import { DocsBehavior, OPEN_IMAGE, openLinkAt, READ_PENDING_HTML, type PendingHtml } from "./editor/docs-behavior";
import { Callout, CustomImage, normalizeLegacyHtml } from "./editor/extensions";
import { LinkTools } from "./editor/LinkTools";
import { SlashCommandMenu } from "./editor/SlashCommandMenu";
import { TableContextMenu, TableToolbar } from "./editor/TableTools";

const EMPTY_HTML_RE = /^(?:<p>(?:\s|<br\s*\/?>)*<\/p>|<div>(?:\s|<br\s*\/?>)*<\/div>)*$/i;

function normalizeEmptyHtml(html: string): string {
  return EMPTY_HTML_RE.test(html.trim()) ? "" : html;
}

/**
 * 套用別人改的內容：只換掉不一樣的那一段，游標留在原位；
 * 也不進復原紀錄，否則我按 Ctrl+Z 會把別人寫的退掉。
 */
function applyRemoteContent(editor: Editor, html: string) {
  const { state, view } = editor;
  const next = createDocument(html, state.schema);
  const start = state.doc.content.findDiffStart(next.content);
  const end = state.doc.content.findDiffEnd(next.content);
  if (start === null || !end) return;
  const overlap = Math.max(0, start - Math.min(end.a, end.b));
  let tr = state.tr;
  try {
    tr.replace(start, end.a + overlap, next.slice(start, end.b + overlap));
  } catch {
    tr = state.tr;
  }
  if (!tr.doc.eq(next)) tr = state.tr.replaceWith(0, state.doc.content.size, next.content);
  view.dispatch(tr.setMeta("addToHistory", false).setMeta("preventUpdate", true));
}

interface O2RichEditorProps {
  label?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  /** 立即通知父層有未送出的修改，HTML 等到 flush 時才產生。 */
  onDirty?: (field?: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  placeholder?: string;
  minHeight?: string;
  readOnly?: boolean;
  getPasteBudget?: () => number;
  fieldName?: string;
}

function O2RichEditorImpl({
  label,
  ariaLabel,
  value,
  onChange,
  onDirty,
  onFocus: onFocusProp,
  onBlur: onBlurProp,
  placeholder,
  minHeight = "140px",
  readOnly = false,
  getPasteBudget,
  fieldName,
}: O2RichEditorProps) {
  const { toast } = useToast();
  const { setActiveEditor, registerEditor, undo, redo } = useActiveEditor();
  const containerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isFocused, setIsFocused] = useState(false);
  const [isImageModalOpen, setIsImageModalOpen] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState("");
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingEditorRef = useRef<Editor | null>(null);
  const latestHtmlRef = useRef<string | null>(null);
  const onChangeRef = useRef(onChange);
  const readOnlyRef = useRef(readOnly);
  const getPasteBudgetRef = useRef(getPasteBudget);
  const onDirtyRef = useRef(onDirty);
  const onFocusRef = useRef(onFocusProp);
  const onBlurRef = useRef(onBlurProp);

  useEffect(() => {
    onChangeRef.current = onChange;
    readOnlyRef.current = readOnly;
    getPasteBudgetRef.current = getPasteBudget;
    onDirtyRef.current = onDirty;
    onFocusRef.current = onFocusProp;
    onBlurRef.current = onBlurProp;
  }, [onChange, readOnly, getPasteBudget, onDirty, onFocusProp, onBlurProp]);

  const flushPendingInput = useCallback((): string | undefined => {
    const currentEditor = pendingEditorRef.current;
    if (!currentEditor) return undefined;

    if (debounceTimer.current !== null) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }

    const html = normalizeEmptyHtml(currentEditor.getHTML());

    // 先清除 dirty，避免 onChange 同步觸發另一個讀取要求時重複送出。
    pendingEditorRef.current = null;
    latestHtmlRef.current = html;
    onChangeRef.current(html);
    return html;
  }, []);

  const flushPendingInputRef = useRef(flushPendingInput);

  useEffect(() => {
    const handleBeforeUnload = () => {
      flushPendingInputRef.current();
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      flushPendingInputRef.current();
    };
  }, []);

  const insertImageFileWithView = useCallback(
    async (file: File, view: NonNullable<ReturnType<typeof useEditor>>["view"], insertPos?: number) => {
      const { selection } = view.state;
      const replaced = insertPos === undefined && selection instanceof NodeSelection && selection.node.type.name === "image"
        ? selection : null;
      // 換掉的那張會空出位置，可以算進來
      const budget = utf8Length(String(replaced?.node.attrs.src ?? "")) +
        (getPasteBudgetRef.current?.() ?? Math.max(0, 900_000 - utf8Length(view.dom.innerHTML)));
      const compressed = await prepareClipboardImage(
        file,
        Math.min(maxEmbeddedImageBytes, Math.max(0, budget - 512)),
      );
      if (utf8Length(compressed.src) > budget) {
        throw new Error("Exceeds document size");
      }
      const old = replaced && view.state.doc.nodeAt(replaced.from);
      if (replaced && old?.type.name === "image") {
        // 替換時保留大小、位置和自己寫的說明；說明只是舊檔名的話才換掉
        const alt = String(old.attrs.alt ?? "");
        const tr = view.state.tr.setNodeMarkup(replaced.from, undefined, {
          ...old.attrs, src: compressed.src, alt: !alt || /\.\w{3,4}$/.test(alt) ? file.name || "圖片" : alt,
        });
        view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, replaced.from)));
        return;
      }
      const node = view.state.schema.nodes.image?.create({
        src: compressed.src,
        alt: file.name || "圖片",
        width: "75%",
        align: "center",
      });
      if (!node) return;
      if (typeof insertPos === "number") {
        view.dispatch(view.state.tr.insert(insertPos, node));
      } else {
        view.dispatch(view.state.tr.replaceSelectionWith(node));
      }
    },
    [],
  );

  const editorRef = useRef<Editor | null>(null);
  const editor = useEditor({
    immediatelyRender: false,
    editable: !readOnly,
    content: normalizeLegacyHtml(value || ""),
    extensions: [
      DocsBehavior.configure({ onUndo: undo, onRedo: redo }),
      StarterKit.configure({
        undoRedo: { depth: 500 },
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          defaultProtocol: "https",
          HTMLAttributes: {
            class: "text-orange-600 dark:text-amber-400 underline underline-offset-2 hover:opacity-80",
            target: "_blank",
            rel: "noopener noreferrer",
          },
        },
      }),
      TextStyleKit,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TableKit.configure({
        table: {
          resizable: true,
          HTMLAttributes: {
            class: "editor-table",
          },
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({
        placeholder: placeholder || "輸入內容，或輸入 @ 插入表格、清單…",
      }),
      CustomImage.configure({
        allowBase64: true,
      }),
      Callout,
    ],
    editorProps: {
      attributes: {
        "data-rich-text-editor": "true",
        ...(ariaLabel ? { "aria-label": ariaLabel } : {}),
        class:
          "tiptap w-full max-w-none rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary px-3 py-2 text-base md:text-[15px] leading-relaxed text-foreground break-words min-h-[var(--editor-min-height,140px)] scroll-mb-24",
      },
      handleDrop: (view, event, _slice, moved) => {
        if (moved || readOnlyRef.current) return false;
        const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
          f.type.startsWith("image/"),
        );
        if (!files.length) return false;
        event.preventDefault();
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
        void (async () => {
          try {
            for (const file of files) {
              await insertImageFileWithView(file, view, coords?.pos);
            }
          } catch {
            toast({
              title: "無法插入圖片",
              description: "圖片大小超過文件剩餘容量，請壓縮後再試。",
              variant: "destructive",
            });
          }
        })();
        return true;
      },
      handleClick: (_view, pos, event) => {
        const link = event.target instanceof Element && event.target.closest("a[href]");
        if (!link || !(event.ctrlKey || event.metaKey) || !editorRef.current) return false;
        return openLinkAt(editorRef.current, pos);
      },
      transformPastedHTML: (html) => cleanPastedHtml(normalizeLegacyHtml(html)),
      // 貼到空行時，連段落的對齊與縮排一起帶過來；貼在文字中間才只併入文字
      transformPasted: (slice, view) => {
        const { $from, empty } = view.state.selection;
        const first = slice.content.firstChild;
        const styled = first?.type.name === "paragraph" && (first.attrs.textAlign || first.attrs.indent);
        if (!styled || !slice.openStart || !empty || $from.parent.content.size || $from.parent.type.name !== "paragraph") return slice;
        return new Slice(slice.content, 0, slice.content.childCount === 1 ? 0 : slice.openEnd);
      },
      handlePaste: (view, event) => {
        const clipboardData = event.clipboardData;
        if (readOnlyRef.current || !clipboardData) return false;
        const html = clipboardData.getData("text/html");
        const file = Array.from(clipboardData.files).find((item) => item.type.startsWith("image/"));
        const budget = () =>
          getPasteBudgetRef.current?.() ?? Math.max(0, 900_000 - utf8Length(view.dom.innerHTML));
        const fail = () => toast({
          title: "無法貼上內容",
          description: "請縮小圖片或減少貼上的內容後再試一次。",
          variant: "destructive",
        });

        // 貼上自成一步，復原時不會連前面打的字一起退掉
        view.dispatch(closeHistory(view.state.tr));

        // Word、Excel 複製時會附一張截圖，有文字或表格就以內容為準
        if (file && !/<table|>[^<]*[^\s<][^<]*</i.test(html.replace(/<style[\s\S]*?<\/style>/gi, ""))) {
          event.preventDefault();
          insertImageFileWithView(file, view).catch(fail);
          return true;
        }
        if (!html) return false;

        const cleaned = cleanPastedHtml(normalizeLegacyHtml(html));
        const internal = cleaned.includes("data-pm-slice");
        if (!internal && cleaned.includes("data:image/")) {
          event.preventDefault();
          void (async () => {
            try {
              const template = document.createElement("template");
              template.innerHTML = cleaned;
              const embedded = Array.from(template.content.querySelectorAll<HTMLImageElement>("img[src^='data:']"));
              for (const image of embedded) {
                const source = await (await fetch(image.src)).blob();
                const compressed = await prepareClipboardImage(
                  source,
                  Math.min(maxEmbeddedImageBytes, Math.floor(Math.max(0, budget() - 512) / embedded.length)),
                );
                image.src = compressed.src;
                image.width = compressed.width;
                image.height = compressed.height;
                image.style.height = "auto";
              }
              if (utf8Length(template.innerHTML) > budget()) throw new Error("Clipboard content exceeds available document size");
              view.focus();
              view.pasteHTML(template.innerHTML);
            } catch {
              fail();
            }
          })();
          return true;
        }
        if (utf8Length(cleaned) > budget()) {
          event.preventDefault();
          fail();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor: currentEditor, transaction }) => {
      // 內容以表格或清單結尾時，光是點進來就會自動補一個空段落；使用者沒改東西就不寫入
      if (readOnlyRef.current || !transaction.docChanged) return;

      const wasDirty = pendingEditorRef.current !== null;
      pendingEditorRef.current = currentEditor;

      if (!wasDirty) {
        onDirtyRef.current?.(fieldName);
      }

      if (debounceTimer.current !== null) {
        clearTimeout(debounceTimer.current);
      }

      debounceTimer.current = setTimeout(() => {
        flushPendingInputRef.current();
      }, 350);
    },
    onFocus: ({ editor: currentEditor }) => {
      if (readOnlyRef.current) return;
      setIsFocused(true);
      setActiveEditor(currentEditor);
      onFocusRef.current?.();
    },
    onBlur: ({ event }) => {
      flushPendingInputRef.current();

      const nextTarget = (event as FocusEvent | undefined)?.relatedTarget as Node | null;
      if (
        nextTarget &&
        nextTarget instanceof Element &&
        (containerRef.current?.contains(nextTarget) ||
          nextTarget.closest("[data-editor-format-control]") ||
          nextTarget.closest("[data-editor-floating]"))
      ) {
        return;
      }
      if (typeof document !== "undefined" && document.querySelector('[data-mobile-sheet-open="true"]')) {
        return;
      }
      setIsFocused(false);
      onBlurRef.current?.();
    },
  });

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editorRef.current = editor;
    const openImageDialog = () => setIsImageModalOpen(true);
    const dom = editor.view.dom;

    const readPendingHtml = (event: Event) => {
      if (pendingEditorRef.current !== editor) return;
      const html = flushPendingInputRef.current();
      if (html !== undefined) {
        (event as CustomEvent<PendingHtml>).detail.html = html;
      }
    };

    dom.addEventListener(OPEN_IMAGE, openImageDialog);
    dom.addEventListener(READ_PENDING_HTML, readPendingHtml);
    const unregister = registerEditor(editor, fieldName);

    return () => {
      dom.removeEventListener(OPEN_IMAGE, openImageDialog);
      dom.removeEventListener(READ_PENDING_HTML, readPendingHtml);
      if (editorRef.current === editor) editorRef.current = null;
      unregister();
    };
  }, [editor, registerEditor, fieldName]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    const flushEditor = () => {
      if (pendingEditorRef.current === editor) {
        flushPendingInputRef.current();
      }
    };

    editor.on("destroy", flushEditor);

    return () => {
      flushEditor();
      editor.off("destroy", flushEditor);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return;
    if (editor.isEditable !== !readOnly) {
      editor.setEditable(!readOnly);
    }
  }, [editor, readOnly]);

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const dom = editor.view.dom;
    if (ariaLabel) dom.setAttribute("aria-label", ariaLabel);
    else dom.removeAttribute("aria-label");
  }, [editor, ariaLabel]);

  // Sync external value changes without firing onUpdate loops
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    // 尚未提交的本機文字由 flushPendingInput 負責，不能被舊 snapshot 蓋掉。
    if (pendingEditorRef.current === editor) return;

    const nextContent = normalizeLegacyHtml(value || "");
    const nextHtml = normalizeEmptyHtml(nextContent);

    // 自己剛提交的內容繞回來時保留目前的游標與復原紀錄。
    if (nextHtml === latestHtmlRef.current) return;

    // applyRemoteContent 會比對 ProseMirror 文件並使用 preventUpdate。
    applyRemoteContent(editor, nextContent);
    latestHtmlRef.current = nextHtml;
  }, [editor, value]);

  const handleInsertImageUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editor) return;
    const raw = imageUrlInput.trim();
    if (!raw) return;
    try {
      const resolved = new URL(raw, window.location.href);
      if (!["https:", "http:"].includes(resolved.protocol)) return;
      const isMobileViewport = typeof window !== "undefined" && window.innerWidth < 768;
      if (editor.isActive("image")) {
        if (isMobileViewport) {
          editor.commands.updateAttributes("image", { src: resolved.href });
        } else {
          editor.chain().focus().updateAttributes("image", { src: resolved.href }).run();
        }
      } else {
        const attrs = { src: resolved.href, alt: "", width: "75%", align: "center" } as never;
        if (isMobileViewport) {
          editor.commands.setImage(attrs);
        } else {
          editor.chain().focus().setImage(attrs).run();
        }
      }
      setImageUrlInput("");
      setIsImageModalOpen(false);
    } catch {
      toast({ title: "網址格式不正確", variant: "destructive" });
    }
  };

  const handleUploadImageFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !editor) return;
    setIsUploadingImage(true);
    try {
      await insertImageFileWithView(file, editor.view);
      setIsImageModalOpen(false);
    } catch {
      toast({
        title: "無法上傳圖片",
        description: "圖片大小超過文件剩餘容量，請選擇較小的圖片。",
        variant: "destructive",
      });
    } finally {
      setIsUploadingImage(false);
    }
  };

  return (
    <div ref={containerRef} className="w-full space-y-1.5 text-left">
      {label && (
        <div className="flex items-center px-1">
          <label className="text-xs font-medium text-stone-500 dark:text-slate-400">
            {label}
          </label>
        </div>
      )}

      <div
        style={{ "--editor-min-height": minHeight } as React.CSSProperties}
        className={cn(
          "group relative overflow-visible rounded-xl border",
          readOnly
            ? "border-transparent bg-transparent"
            : isFocused
              ? "border-orange-500/40 bg-white/95 ring-2 ring-orange-500/20 dark:border-amber-400/40 dark:bg-white/[0.03] dark:ring-amber-400/20"
              : "border-transparent bg-transparent hover:border-stone-200/80 hover:bg-stone-50/45 dark:hover:border-white/10 dark:hover:bg-white/[0.015]",
        )}
      >
        <EditorContent editor={editor} />

        {!readOnly && editor && (
          <>
            <LinkTools editor={editor} />
            {isFocused && (
              <>
                <SlashCommandMenu editor={editor} />
                <TableToolbar editor={editor} />
              </>
            )}
            <TableContextMenu editor={editor} />
          </>
        )}

        {/* Centered Image Insert Dialog (Local Upload + URL) */}
        {isImageModalOpen && (
          <Dialog open={isImageModalOpen} onOpenChange={setIsImageModalOpen}>
            <DialogContent
              data-editor-format-control=""
              className="max-w-sm rounded-2xl border-stone-200/80 bg-white/95 backdrop-blur-xl dark:border-white/15 dark:bg-[#14191C]/95"
            >
              <DialogHeader>
                <DialogTitle className="text-base">{editor?.isActive("image") ? "替換圖片" : "插入圖片"}</DialogTitle>
                <DialogDescription className="text-xs">
                  圖片會自動壓縮後存進教案。也可以直接把圖片貼到內文。
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleUploadImageFile(e)}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={isUploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-10 w-full gap-2 rounded-xl border-dashed border-orange-500/45 bg-orange-500/5 text-xs font-medium text-orange-700 hover:bg-orange-500/10 dark:text-orange-300"
                >
                  <Upload className="size-4" aria-hidden="true" />
                  {isUploadingImage ? "正在壓縮處理圖片…" : "從裝置選擇圖片"}
                </Button>

                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  或貼上網址
                  <span className="h-px flex-1 bg-border" />
                </div>

                <form onSubmit={handleInsertImageUrl} className="flex gap-2">
                  <Input
                    type="url"
                    required
                    aria-label="圖片網址"
                    placeholder="https://example.com/image.jpg"
                    value={imageUrlInput}
                    onChange={(e) => setImageUrlInput(e.target.value)}
                    className="h-9 text-base sm:text-xs"
                  />
                  <Button type="submit" size="sm" className="h-9 shrink-0 px-3 text-xs">
                    {editor?.isActive("image") ? "替換" : "插入"}
                  </Button>
                </form>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </div>
  );
}

export const O2RichEditor = React.memo(O2RichEditorImpl);
