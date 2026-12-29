"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Baseline, Bold, ChevronDown, Code, Highlighter,
  Image as ImageIcon, IndentDecrease, IndentIncrease, Italic, Keyboard, Link as LinkIcon, List, ListChecks,
  ListOrdered, MessageSquareWarning, Minus, MoreVertical, Plus, Quote, RemoveFormatting, Strikethrough,
  Table as TableIcon, Type, Underline, type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { currentFontSize, openEditorDialog, OPEN_IMAGE, OPEN_LINK, setFontSize } from "./editor/docs-behavior";
import { useActiveEditor } from "./editor/editor-context";
import { insertTableTemplate } from "./editor/TableTools";

const fontFamilies = [
  ["預設字型", ""],
  ["微軟正黑體", "Microsoft JhengHei"],
  ["新細明體", "PMingLiU"],
  ["標楷體", "DFKai-SB"],
  ["思源黑體", "Noto Sans TC"],
  ["思源宋體", "Noto Serif TC"],
  ["Arial", "Arial"],
  ["Georgia", "Georgia"],
  ["Courier New", "Courier New"],
] as const;
const fontSizes = [10, 12, 14, 15, 16, 18, 20, 24, 28, 32, 40];
const textColors = ["#0f172a", "#e11d48", "#d97706", "#ca8a04", "#16a34a", "#2563eb", "#7c3aed", "#db2777"];
const highlightColors = ["#fef08a", "#fed7aa", "#bbf7d0", "#bfdbfe", "#e9d5ff", "#fecdd3"];
const textStyles = [
  ["內文", 0, "Ctrl+Alt+0", "text-sm"],
  ["標題 1", 1, "Ctrl+Alt+1", "text-xl font-bold"],
  ["標題 2", 2, "Ctrl+Alt+2", "text-lg font-semibold"],
  ["標題 3", 3, "Ctrl+Alt+3", "text-base font-semibold"],
] as const;
const alignments = [
  ["left", "靠左對齊", AlignLeft, "Ctrl+Shift+L"],
  ["center", "置中對齊", AlignCenter, "Ctrl+Shift+E"],
  ["right", "靠右對齊", AlignRight, "Ctrl+Shift+R"],
  ["justify", "左右對齊", AlignJustify, "Ctrl+Shift+J"],
] as const;

/** 桌機工具列的分組與寬度（px）。放不下的組從後面開始收進「更多格式」。 */
const desktopGroups = [
  ["style", 92], ["font", 116], ["size", 112], ["text", 168], ["insert", 104], ["paragraph", 152], ["indent", 104],
] as const;
type Group = (typeof desktopGroups)[number][0];
const RESERVED = 40; // 「更多格式」

const activeClass = "bg-orange-100 text-orange-900 dark:bg-orange-400/20 dark:text-orange-200";
const hoverClass = "hover:bg-stone-200/70 dark:hover:bg-white/10";
const focusClass = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500";

interface ToolProps {
  label: string;
  icon: LucideIcon;
  keys?: string;
  active?: boolean;
  disabled?: boolean;
  large?: boolean;
  onClick: () => void;
}

function Tool({ label, icon: Icon, keys, active, disabled, large, onClick }: ToolProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={keys ? `${label} (${keys})` : label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg text-stone-700 transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.96] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:text-stone-200",
        large ? "size-11" : "size-8", hoverClass, focusClass, active && activeClass,
      )}
    >
      <Icon className={large ? "size-5" : "size-4"} aria-hidden="true" />
    </button>
  );
}

function Row({ label, keys, icon: Icon, active, onClick, children, className }: {
  label: string; keys?: string; icon?: LucideIcon; active?: boolean; onClick: () => void;
  children?: React.ReactNode; className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "flex min-h-9 w-full items-center gap-3 rounded-lg px-3 text-left text-sm max-md:min-h-11",
        hoverClass, focusClass, active && activeClass, className,
      )}
    >
      {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      <span className="min-w-0 flex-1 truncate">{children ?? label}</span>
      {keys && <span className="shrink-0 text-xs text-muted-foreground max-md:hidden">{keys}</span>}
    </button>
  );
}

function Palette({ colors, name, current, onPick, onReset, resetLabel }: {
  colors: string[]; name: string; current?: string; onPick: (color: string) => void; onReset: () => void; resetLabel: string;
}) {
  return (
    <div className="space-y-2">
      <Row label={resetLabel} onClick={onReset} active={!current} />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(2rem,1fr))] gap-1.5 px-1 pb-1 max-md:grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))]">
        {colors.map((color) => (
          <button
            key={color}
            type="button"
            aria-label={`${name} ${color}`}
            aria-pressed={current === color}
            title={color}
            onClick={() => onPick(color)}
            className={cn("h-8 rounded-md border border-black/15 max-md:h-11 dark:border-white/20", focusClass,
              current === color && "ring-2 ring-orange-500 ring-offset-2 ring-offset-background")}
            style={{ backgroundColor: color }}
          />
        ))}
        <input
          type="color"
          aria-label={`自訂${name}`}
          title={`自訂${name}`}
          className="h-8 w-full cursor-pointer rounded-md border bg-transparent p-0.5 max-md:h-11"
          onChange={(event) => onPick(event.target.value)}
        />
      </div>
    </div>
  );
}

function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [size, setSize] = useState({ rows: 0, cols: 0 });
  return (
    <div>
      <div className="grid w-max grid-cols-6 gap-1" onMouseLeave={() => setSize({ rows: 0, cols: 0 })}>
        {Array.from({ length: 36 }, (_, index) => {
          const rows = Math.floor(index / 6) + 1;
          const cols = (index % 6) + 1;
          return (
            <button
              key={index}
              type="button"
              aria-label={`${rows} × ${cols}`}
              title={`${rows} 列 ${cols} 欄`}
              onMouseEnter={() => setSize({ rows, cols })}
              onFocus={() => setSize({ rows, cols })}
              onClick={() => onPick(rows, cols)}
              className={cn(
                "size-7 rounded border border-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary max-md:size-11 dark:border-white/20",
                rows <= size.rows && cols <= size.cols && "border-orange-500 bg-orange-200 dark:bg-orange-400/40",
              )}
            />
          );
        })}
      </div>
      <p className="pt-2 text-center text-xs text-muted-foreground" aria-live="polite">
        {size.rows ? `${size.rows} 列 × ${size.cols} 欄` : "選擇列數與欄數"}
      </p>
    </div>
  );
}

const normalizeFont = (family?: string | null) => family?.split(",")[0].replace(/["']/g, "").trim() ?? "";

/** 任何會影響按鈕狀態的變動都重新整理工具列。 */
function useEditorState(editor: Editor | null) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!editor) return;
    const refresh = () => tick((value) => (value + 1) % 10_000);
    editor.on("transaction", refresh);
    editor.on("focus", refresh);
    return () => {
      editor.off("transaction", refresh);
      editor.off("focus", refresh);
    };
  }, [editor]);
}

interface ToolbarProps {
  mobile?: boolean;
  onShowShortcuts?: () => void;
  /** 手機版放在工具列最前面的按鈕，以及格式面板最下面的檢視設定。 */
  leading?: React.ReactNode;
  viewControls?: React.ReactNode;
}

export function MarkdownToolbar({ mobile = false, onShowShortcuts, leading, viewControls }: ToolbarProps) {
  const { activeEditor } = useActiveEditor();
  const editor = activeEditor && !activeEditor.isDestroyed && activeEditor.isEditable ? activeEditor : null;
  useEditorState(editor);
  const [open, setOpen] = useState<string | null>(null);
  const [sizeInput, setSizeInput] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState<number>(desktopGroups.length);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (mobile || !container) return;
    const measure = () => {
      let used = RESERVED;
      const count = desktopGroups.findIndex(([, width]) => (used += width + 9) > container.clientWidth);
      setVisibleCount(count < 0 ? desktopGroups.length : count);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, [mobile]);

  const disabled = !editor;
  const hint = disabled ? "先點一下要編輯的內文欄位" : undefined;
  const isActive = (name: string | Record<string, unknown>, attributes?: Record<string, unknown>) =>
    Boolean(typeof name === "string" ? editor?.isActive(name, attributes) : editor?.isActive(name));
  const run = (action: (editor: Editor) => unknown, close = false) => () => {
    if (editor) action(editor);
    if (close) setOpen(null);
  };
  const chain = (instance: Editor) => instance.chain().focus();

  const level = [1, 2, 3].find((value) => isActive("heading", { level: value })) ?? 0;
  const style = textStyles.find(([, value]) => value === level)!;
  const attributes = editor?.getAttributes("textStyle") ?? {};
  const family = normalizeFont(attributes.fontFamily);
  const fontLabel = fontFamilies.find(([, value]) => value.toLowerCase() === family.toLowerCase())?.[0] ?? family;
  const size = editor ? currentFontSize(editor) : 15;
  const color = attributes.color as string | undefined;
  const highlight = (editor?.getAttributes("highlight").color ?? attributes.backgroundColor) as string | undefined;
  const alignment = alignments.find(([value]) => isActive({ textAlign: value })) ?? alignments[0];
  const inTable = isActive("table");
  const canIndent = (direction: 1 | -1) => Boolean(editor?.can().changeIndent(direction));

  const popover = (name: string, trigger: React.ReactNode, content: React.ReactNode, className?: string) => (
    <Popover open={open === name} onOpenChange={(next) => setOpen(next ? name : null)}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        data-editor-format-control=""
        side={mobile ? "top" : "bottom"}
        align="start"
        sideOffset={6}
        collisionPadding={8}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
        onMouseDown={keepFocus}
        className={cn(
          "z-[125] max-h-[min(var(--radix-popover-content-available-height),32rem)] overflow-y-auto rounded-xl border-stone-200/90 bg-white p-1.5 shadow-xl dark:border-white/15 dark:bg-[#14191C]",
          mobile && "max-h-[min(var(--radix-popover-content-available-height),50dvh)] w-[calc(100vw-1rem)] p-3",
          className,
        )}
      >
        {content}
      </PopoverContent>
    </Popover>
  );
  const dropdown = (props: { label: string; title?: string; text: React.ReactNode; className?: string }) => (
    <button
      type="button"
      aria-label={props.label}
      title={hint ?? props.title ?? props.label}
      disabled={disabled}
      className={cn(
        "flex h-8 shrink-0 items-center justify-between gap-1 rounded-lg px-2 text-sm text-stone-700 disabled:opacity-35 dark:text-stone-200",
        hoverClass, focusClass, props.className,
      )}
    >
      <span className="flex min-w-0 items-center truncate">{props.text}</span>
      <ChevronDown className="size-3 shrink-0 opacity-60" aria-hidden="true" />
    </button>
  );
  const tool = (props: Omit<ToolProps, "large" | "disabled"> & { disabled?: boolean }) => (
    <Tool key={props.label} {...props} large={mobile} disabled={disabled || props.disabled} />
  );
  const mark = (name: string, label: string, icon: LucideIcon, keys: string, action: (instance: Editor) => unknown) =>
    tool({ label, icon, keys, active: isActive(name), onClick: run(action) });

  const styleList = (
    <div className={mobile ? "grid grid-cols-4 gap-1" : "w-52"}>
      {textStyles.map(([label, value, keys, className]) => (
        <Row
          key={label}
          label={label}
          keys={mobile ? undefined : keys}
          active={level === value}
          className={mobile ? "justify-center px-1 text-center" : undefined}
          onClick={run((instance) => value
            ? chain(instance).setHeading({ level: value }).run()
            : chain(instance).setParagraph().run(), !mobile)}
        >
          <span className={mobile ? undefined : className}>{label}</span>
        </Row>
      ))}
    </div>
  );
  const fontList = (
    <div className={mobile ? "flex gap-1 overflow-x-auto pb-1" : "w-48"}>
      {fontFamilies.map(([label, value]) => (
        <Row
          key={label}
          label={label}
          active={fontLabel === label}
          className={mobile ? "w-auto shrink-0 border border-stone-200 dark:border-white/15" : undefined}
          onClick={run((instance) => value
            ? chain(instance).setFontFamily(value).run()
            : chain(instance).unsetFontFamily().run(), !mobile)}
        >
          <span style={{ fontFamily: value || undefined }}>{label}</span>
        </Row>
      ))}
    </div>
  );
  const sizeStep = (delta: 1 | -1) => tool({
    label: delta > 0 ? "放大字級" : "縮小字級",
    icon: delta > 0 ? Plus : Minus,
    keys: delta > 0 ? "Ctrl+Shift+." : "Ctrl+Shift+,",
    onClick: run((instance) => setFontSize(instance, currentFontSize(instance) + delta)),
  });
  const sizeControl = (
    <>
      {sizeStep(-1)}
      {mobile ? <span className="min-w-14 text-center text-sm tabular-nums" aria-live="polite">{size}px</span> : popover("size",
        <button
          type="button"
          aria-label={`字級 ${size}px`}
          title={hint ?? "字級"}
          disabled={disabled}
          onClick={() => setSizeInput(String(size))}
          className={cn("h-7 w-9 shrink-0 rounded-md border border-stone-300 text-center text-sm tabular-nums disabled:opacity-35 dark:border-white/20", hoverClass, focusClass)}
        >
          {size}
        </button>,
        <>
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!editor || !sizeInput.trim()) return;
              const parsed = Number(sizeInput);
              if (!Number.isFinite(parsed)) return;
              const clamped = Math.min(120, Math.max(8, Math.round(parsed)));
              if (setFontSize(editor, clamped)) {
                setSizeInput(String(clamped));
                setOpen(null);
              }
            }}
            className="p-1"
          >
            <Input
              aria-label="自訂字級"
              type="number"
              min={8}
              max={120}
              value={sizeInput}
              onChange={(event) => setSizeInput(event.target.value)}
              className="h-9"
            />
          </form>
          {fontSizes.map((value) => (
            <Row key={value} label={`${value}px`} active={size === value} onClick={run((instance) => setFontSize(instance, value), true)} />
          ))}
        </>,
        "w-28",
      )}
      {sizeStep(1)}
    </>
  );
  const textPalette = (
    <Palette
      colors={textColors} name="字色" current={color} resetLabel="自動（預設字色）"
      onPick={(value) => run((instance) => chain(instance).setColor(value).run())()}
      onReset={run((instance) => chain(instance).unsetColor().run(), !mobile)}
    />
  );
  const highlightPalette = (
    <Palette
      colors={highlightColors} name="底色" current={highlight} resetLabel="無醒目顏色"
      onPick={(value) => run((instance) => chain(instance).unsetBackgroundColor().setHighlight({ color: value }).run())()}
      onReset={run((instance) => chain(instance).unsetHighlight().unsetBackgroundColor().run(), !mobile)}
    />
  );
  const colorButton = (name: string, label: string, Icon: LucideIcon, value: string | undefined, content: React.ReactNode) => popover(name,
    <button
      type="button"
      aria-label={label}
      title={hint ?? label}
      disabled={disabled}
      className={cn("flex size-8 shrink-0 flex-col items-center justify-center gap-px rounded-lg text-stone-700 disabled:opacity-35 dark:text-stone-200", hoverClass, focusClass)}
    >
      <Icon className="size-4" aria-hidden="true" />
      <span className="h-[3px] w-4 rounded-full" style={{ backgroundColor: value ?? "currentColor" }} />
    </button>,
    content, "w-56",
  );
  const alignTools = alignments.map(([value, label, icon, keys]) => tool({
    label, icon, keys, active: alignment[0] === value,
    onClick: run((instance) => chain(instance).setTextAlign(value).run(), !mobile && visibleCount > 5),
  }));
  const lists = [
    mark("taskList", "核取清單", ListChecks, "Ctrl+Shift+9", (instance) => chain(instance).toggleTaskList().run()),
    mark("bulletList", "項目符號", List, "Ctrl+Shift+8", (instance) => chain(instance).toggleBulletList().run()),
    mark("orderedList", "編號清單", ListOrdered, "Ctrl+Shift+7", (instance) => chain(instance).toggleOrderedList().run()),
  ];
  const bold = mark("bold", "粗體", Bold, "Ctrl+B", (instance) => chain(instance).toggleBold().run());
  const emphasis = [
    mark("italic", "斜體", Italic, "Ctrl+I", (instance) => chain(instance).toggleItalic().run()),
    mark("underline", "底線", Underline, "Ctrl+U", (instance) => chain(instance).toggleUnderline().run()),
  ];
  const indentTools = [
    tool({ label: "減少縮排", icon: IndentDecrease, keys: "Shift+Tab", disabled: !canIndent(-1), onClick: run((instance) => chain(instance).changeIndent(-1).run()) }),
    tool({ label: "增加縮排", icon: IndentIncrease, keys: "Tab", disabled: !canIndent(1), onClick: run((instance) => chain(instance).changeIndent(1).run()) }),
    tool({ label: "清除格式", icon: RemoveFormatting, keys: "Ctrl+\\", onClick: run((instance) => chain(instance).clearFormatting().run()) }),
  ];
  const linkTool = tool({ label: "插入連結", icon: LinkIcon, keys: "Ctrl+K", active: isActive("link"), onClick: run((instance) => openEditorDialog(instance, OPEN_LINK), true) });
  const imageTool = tool({ label: "插入圖片", icon: ImageIcon, onClick: run((instance) => openEditorDialog(instance, OPEN_IMAGE), true) });
  const tablePicker = (
    <>
      <Row label="流程表" icon={TableIcon} onClick={run((instance) => insertTableTemplate(instance, "flow"), true)} />
      <Row label="分工表" icon={TableIcon} onClick={run((instance) => insertTableTemplate(instance, "job"), true)} />
      <p className="px-1 pb-1.5 pt-2 text-xs text-muted-foreground">空白表格</p>
      <TablePicker onPick={(rows, cols) => run((instance) => chain(instance).insertTable({ rows, cols, withHeaderRow: false }).run(), true)()} />
    </>
  );
  const extras = (close: boolean) => [
    ["strike", "刪除線", Strikethrough, "Alt+Shift+5", (instance: Editor) => chain(instance).toggleStrike().run()],
    ["code", "行內程式碼", Code, "Ctrl+E", (instance: Editor) => chain(instance).toggleCode().run()],
    ["blockquote", "引言", Quote, "", (instance: Editor) => chain(instance).toggleBlockquote().run()],
    ["callout", "重點提醒框", MessageSquareWarning, "", (instance: Editor) => chain(instance).toggleCallout({ tone: "tip" }).run()],
    ["horizontalRule", "分隔線", Minus, "", (instance: Editor) => chain(instance).setHorizontalRule().run()],
  ].map(([name, label, icon, keys, action]) => (
    <Row
      key={label as string}
      label={label as string}
      icon={icon as LucideIcon}
      keys={keys as string}
      active={isActive(name as string)}
      onClick={run(action as (instance: Editor) => unknown, close)}
    />
  ));

  const groups: Record<Group, React.ReactNode> = {
    style: popover("style", dropdown({ label: `樣式 ${style[0]}`, text: style[0], className: "w-[92px]" }), styleList),
    font: popover("font", dropdown({ label: `字型 ${fontLabel}`, text: <span className="truncate">{fontLabel}</span>, className: "w-[116px]" }), fontList),
    size: sizeControl,
    text: (
      <>
        {bold}{emphasis}
        {colorButton("color", "文字顏色", Baseline, color, textPalette)}
        {colorButton("highlight", "醒目顏色", Highlighter, highlight ?? "transparent", highlightPalette)}
      </>
    ),
    insert: (
      <>
        {linkTool}{imageTool}
        {popover("table", <button
          type="button" aria-label="插入表格" title={hint ?? "插入表格"} disabled={disabled}
          className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-stone-700 disabled:opacity-35 dark:text-stone-200", hoverClass, focusClass)}
        ><TableIcon className="size-4" aria-hidden="true" /></button>, tablePicker, "w-auto p-3")}
      </>
    ),
    paragraph: (
      <>
        {popover("align", dropdown({
          label: `對齊方式 ${alignment[1]}`, text: React.createElement(alignment[2], { className: "size-4", "aria-hidden": true }), className: "w-[46px] px-1.5",
        }), <div className="flex">{alignTools}</div>, "w-auto")}
        {lists}
      </>
    ),
    indent: indentTools,
  };

  if (mobile) {
    const heading = (text: string) => <h3 className="px-1 pb-1 pt-3 text-xs font-medium text-muted-foreground first:pt-0">{text}</h3>;
    const panelButton = (label: string, icon: LucideIcon, name: string) => (
      <button
        type="button" aria-label={label} title={hint ?? label} disabled={disabled}
        className={cn("flex h-11 min-w-0 flex-1 items-center justify-center rounded-lg text-stone-700 disabled:opacity-35 dark:text-stone-200",
          hoverClass, focusClass, open === name && activeClass)}
      >
        {React.createElement(icon, { className: "size-5", "aria-hidden": true })}
      </button>
    );
    return (
      <div role="toolbar" aria-label="文字格式" data-editor-format-control="" onMouseDown={keepFocus}
        className="flex w-full items-center [&>button]:min-w-0 [&>button]:flex-1">
        {leading}
        {bold}
        {lists[1]}
        {lists[0]}
        {popover("format", panelButton("更多格式", Type, "format"), (
          <>
            {heading("段落樣式")}{styleList}
            {heading("文字")}
            <div className="flex flex-wrap items-center">{emphasis}{sizeControl}{indentTools[2]}</div>
            {heading("對齊與縮排")}
            <div className="flex flex-wrap items-center">{alignTools}{lists[2]}{indentTools.slice(0, 2)}</div>
            {heading("字型")}{fontList}
            {heading("文字顏色")}{textPalette}
            {heading("醒目顏色")}{highlightPalette}
            {viewControls && <>{heading("檢視")}{viewControls}</>}
          </>
        ))}
        {popover("insert", panelButton("插入", Plus, "insert"), (
          <>
            {heading("插入")}
            <Row label="插入連結" icon={LinkIcon} onClick={run((instance) => openEditorDialog(instance, OPEN_LINK), true)} />
            <Row label="插入圖片" icon={ImageIcon} onClick={run((instance) => openEditorDialog(instance, OPEN_IMAGE), true)} />
            {!inTable && <>{heading("插入表格")}{tablePicker}{heading("其他")}</>}
            {extras(true)}
          </>
        ))}
      </div>
    );
  }

  const overflow = desktopGroups.slice(visibleCount).map(([name]) => name);
  const separator = <span className="mx-1 h-5 w-px shrink-0 bg-stone-300/80 dark:bg-white/15" aria-hidden="true" />;
  return (
    <div
      ref={containerRef}
      role="toolbar"
      aria-label="文字格式"
      data-editor-format-control=""
      onMouseDown={keepFocus}
      className="flex min-w-0 flex-1 items-center overflow-hidden"
    >
      {desktopGroups.slice(0, visibleCount).map(([name]) => (
        <React.Fragment key={name}>
          <div className="flex shrink-0 items-center">{groups[name]}</div>
          {separator}
        </React.Fragment>
      ))}
      {popover("more", (
        <button type="button" aria-label="更多格式" title="更多格式" disabled={disabled}
          className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg text-stone-700 disabled:opacity-35 dark:text-stone-200", hoverClass, focusClass)}>
          <MoreVertical className="size-4" aria-hidden="true" />
        </button>
      ), (
        <>
          {overflow.includes("text") && <div className="flex">{bold}{emphasis}</div>}
          {overflow.includes("insert") && <div className="flex">{linkTool}{imageTool}</div>}
          {overflow.includes("paragraph") && <><div className="flex">{alignTools}</div><div className="flex">{lists}</div></>}
          {overflow.includes("indent") && <div className="flex">{indentTools}</div>}
          {overflow.includes("text") && <>{textPalette}{highlightPalette}</>}
          {overflow.includes("insert") && <div className="p-1.5">{tablePicker}</div>}
          {overflow.length > 0 && <div className="my-1 h-px bg-border" />}
          {extras(true)}
          <div className="my-1 h-px bg-border" />
          <Row label="鍵盤快速鍵" icon={Keyboard} keys="Ctrl+/" onClick={() => { setOpen(null); onShowShortcuts?.(); }} />
        </>
      ), "w-64")}
    </div>
  );
}

/** 點工具列不搶走內文的焦點，選取範圍和手機鍵盤才會留著。 */
function keepFocus(event: React.MouseEvent) {
  if (event.target instanceof Element && !event.target.closest("input")) event.preventDefault();
}
