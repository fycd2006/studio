"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { getMarkRange, posToDOMRect, type Editor } from "@tiptap/core";
import { Copy, Pencil, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { normalizeLinkUrl } from "@/lib/editor-paste";
import { OPEN_LINK } from "./docs-behavior";
import { Floating } from "./Floating";

interface LinkTarget { from: number; to: number; href: string }

function linkAtCursor(editor: Editor): LinkTarget | null {
  const { selection, schema } = editor.state;
  if (!editor.isEditable || !selection.empty || !editor.isActive("link")) return null;
  const range = getMarkRange(selection.$from, schema.marks.link);
  return range ? { ...range, href: String(editor.getAttributes("link").href ?? "") } : null;
}

/** 游標在連結裡時的網址卡片，以及新增／編輯連結的小表單。 */
export function LinkTools({ editor }: { editor: Editor }) {
  const { toast } = useToast();
  const [card, setCard] = useState<LinkTarget | null>(null);
  const [form, setForm] = useState<{ from: number; to: number; original: string; editing: boolean } | null>(null);
  const [text, setText] = useState("");
  const [url, setUrl] = useState("");
  const [invalid, setInvalid] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  const openForm = useCallback(() => {
    const link = linkAtCursor(editor);
    const { from, to } = link ?? editor.state.selection;
    const original = editor.state.doc.textBetween(from, to, " ");
    setText(original);
    setUrl(link?.href ?? "");
    setInvalid(false);
    setCard(null);
    setForm({ from, to, original, editing: Boolean(link) });
  }, [editor]);

  useEffect(() => {
    const refresh = () => {
      const next = editor.isFocused ? linkAtCursor(editor) : null;
      setCard((prev) => (prev?.from === next?.from && prev?.to === next?.to && prev?.href === next?.href ? prev : next));
    };
    const hide = ({ event }: { event: FocusEvent }) => {
      if ((event?.relatedTarget as Element | null)?.closest?.("[data-editor-floating]")) return;
      setCard(null);
    };
    const dom = editor.view.dom;
    editor.on("transaction", refresh);
    editor.on("focus", refresh);
    editor.on("blur", hide);
    dom.addEventListener(OPEN_LINK, openForm);
    return () => {
      editor.off("transaction", refresh);
      editor.off("focus", refresh);
      editor.off("blur", hide);
      dom.removeEventListener(OPEN_LINK, openForm);
    };
  }, [editor, openForm]);

  useEffect(() => {
    if (!form) return;
    const close = (event: PointerEvent) => {
      if (!formRef.current?.contains(event.target as Node)) setForm(null);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [form]);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const href = normalizeLinkUrl(url);
    if (!form || !href) return setInvalid(true);
    const label = text.trim() || url.trim();
    const { from, to, original } = form;
    if (from !== to && label === original.trim()) {
      editor.chain().focus().setTextSelection({ from, to }).setLink({ href }).setTextSelection(to).run();
    } else {
      editor.chain().focus()
        .insertContentAt({ from, to }, { type: "text", text: label, marks: [{ type: "link", attrs: { href } }] })
        .run();
    }
    setForm(null);
  };

  if (form) {
    return (
      <Floating getRect={() => posToDOMRect(editor.view, form.from, form.to)} className="w-[min(20rem,calc(100vw-1rem))] p-3">
        <form
          ref={formRef}
          onSubmit={submit}
          onBlur={(event) => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setForm(null);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setForm(null);
            editor.commands.focus();
          }}
          className="space-y-2"
        >
          <Input
            aria-label="連結文字"
            placeholder="顯示的文字"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="h-10"
          />
          <Input
            autoFocus
            aria-label="連結網址"
            aria-invalid={invalid}
            placeholder="貼上網址，例如 example.com"
            inputMode="url"
            autoCapitalize="none"
            value={url}
            onChange={(event) => { setUrl(event.target.value); setInvalid(false); }}
            className="h-10"
          />
          {invalid && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">這不是可以使用的網址，請檢查一下。</p>}
          <div className="flex justify-end">
            <Button type="submit" size="sm" className="h-9">{form.editing ? "更新連結" : "加入連結"}</Button>
          </div>
        </form>
      </Floating>
    );
  }

  if (!card) return null;
  const iconButton = "size-9 shrink-0 max-md:size-11";
  return (
    <Floating
      data-link-card=""
      getRect={() => posToDOMRect(editor.view, card.from, card.to)}
      onMouseDown={(event) => event.preventDefault()}
      className="flex max-w-[min(26rem,calc(100vw-1rem))] items-center gap-0.5 p-1 pl-3"
    >
      <a
        href={card.href}
        target="_blank"
        rel="noopener noreferrer"
        title="在新分頁開啟 (Alt+Enter)"
        className="mr-1 min-w-0 flex-1 truncate text-sm text-orange-700 underline-offset-2 hover:underline dark:text-amber-400"
      >
        {card.href.replace(/^https?:\/\//, "").replace(/\/$/, "")}
      </a>
      <Button
        type="button" variant="ghost" size="icon" aria-label="複製連結" title="複製連結" className={iconButton}
        onClick={() => {
          navigator.clipboard.writeText(card.href).then(
            () => toast({ title: "已複製連結" }),
            () => toast({ title: "無法複製連結", variant: "destructive" }),
          );
        }}
      >
        <Copy className="size-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon" aria-label="編輯連結" title="編輯連結 (Ctrl+K)" className={iconButton} onClick={openForm}>
        <Pencil className="size-4" />
      </Button>
      <Button
        type="button" variant="ghost" size="icon" aria-label="移除連結" title="移除連結" className={iconButton}
        onClick={() => editor.chain().focus().extendMarkRange("link").unsetLink().setTextSelection(card.to).run()}
      >
        <Unlink className="size-4" />
      </Button>
    </Floating>
  );
}
