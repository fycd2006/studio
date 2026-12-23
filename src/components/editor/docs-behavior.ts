import { Extension, InputRule, markInputRule, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { MarkType } from "@tiptap/pm/model";

const INDENT_STEP = 36;
const INDENT_MAX = 8;
const blockTypes = ["paragraph", "heading"];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    docsBehavior: {
      changeIndent: (direction: 1 | -1) => ReturnType;
      moveBlock: (direction: 1 | -1) => ReturnType;
      clearFormatting: () => ReturnType;
    };
  }
}

/** 由編輯器發出、O2RichEditor 接手開啟對話框的事件。 */
export const OPEN_LINK = "editor:link";
export const OPEN_IMAGE = "editor:image";
/** 向編輯器要還沒送出的內容；沒有的話 detail.html 維持空的。 */
export const READ_PENDING_HTML = "editor:read-pending-html";
export interface PendingHtml { html?: string }
export const openEditorDialog = (editor: Editor, name: typeof OPEN_LINK | typeof OPEN_IMAGE) =>
  editor.view.dom.dispatchEvent(new Event(name));

/** 開啟游標所在（或指定位置）的連結；沒有連結就回 false。 */
export function openLinkAt(editor: Editor, pos = editor.state.selection.from): boolean {
  const { doc, schema } = editor.state;
  const $pos = doc.resolve(pos);
  const mark = [$pos.nodeAfter, $pos.nodeBefore]
    .flatMap((node) => node?.marks ?? []).find(({ type }) => type === schema.marks.link);
  if (!mark?.attrs.href) return false;
  window.open(mark.attrs.href, "_blank", "noopener,noreferrer");
  return true;
}

const activeListItem = (editor: Editor) =>
  editor.isActive("taskItem") ? "taskItem" : editor.isActive("listItem") ? "listItem" : null;

/** 游標處實際看到的字級（標題沒有寫字級，也要顯示真正的大小）。 */
export function currentFontSize(editor: Editor): number {
  const raw = editor.getAttributes("textStyle").fontSize as string | undefined;
  const parsed = raw ? parseFloat(raw) * (raw.endsWith("pt") ? 4 / 3 : 1) : NaN;
  if (raw && !/(?:em|%)$/.test(raw) && Number.isFinite(parsed)) return Math.round(parsed);
  const { from, empty } = editor.state.selection;
  const { node, offset } = editor.view.domAtPos(empty ? from : Math.min(from + 1, editor.state.doc.content.size));
  const target = node instanceof HTMLElement ? node.children[offset] ?? node : node.parentElement;
  const size = target ? parseFloat(getComputedStyle(target).fontSize) : NaN;
  return Number.isFinite(size) ? Math.round(size) : 15;
}

export function setFontSize(editor: Editor, size: number) {
  if (!Number.isInteger(size) || size < 8 || size > 120) return false;
  return editor.chain().focus().setFontSize(size + "px").run();
}

export const DocsBehavior = Extension.create<{ onUndo: () => void; onRedo: () => void }>({
  name: "docsBehavior",
  priority: 1000,

  addOptions() {
    return { onUndo: () => {}, onRedo: () => {} };
  },

  addGlobalAttributes() {
    return [{
      types: blockTypes,
      attributes: {
        indent: {
          default: 0,
          parseHTML: (element) => {
            const raw = element.style.marginLeft;
            const px = parseFloat(raw) * (raw.endsWith("pt") ? 4 / 3 : 1);
            return Number.isFinite(px) ? Math.min(INDENT_MAX, Math.max(0, Math.round(px / INDENT_STEP))) : 0;
          },
          renderHTML: ({ indent }) => (indent ? { style: `margin-left: ${indent * INDENT_STEP}px` } : {}),
        },
      },
    }];
  },

  addCommands() {
    return {
      changeIndent: (direction) => ({ editor, commands, state, tr, dispatch }) => {
        const item = activeListItem(editor);
        if (item) return direction > 0 ? commands.sinkListItem(item) : commands.liftListItem(item);
        let changed = false;
        state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
          if (!blockTypes.includes(node.type.name)) return;
          const indent = Math.min(INDENT_MAX, Math.max(0, (node.attrs.indent || 0) + direction));
          if (indent === node.attrs.indent) return;
          changed = true;
          if (dispatch) tr.setNodeAttribute(pos, "indent", indent);
        });
        return changed;
      },

      moveBlock: (direction) => ({ state, tr, dispatch }) => {
        const { $from, $to } = state.selection;
        let depth = $from.depth;
        for (let d = $from.depth; d > 0; d--) {
          if (["listItem", "taskItem"].includes($from.node(d).type.name)) { depth = d; break; }
        }
        if (depth < 1 || $to.depth < depth || $from.start(depth - 1) !== $to.start(depth - 1)) return false;
        const parent = $from.node(depth - 1);
        const first = $from.index(depth - 1);
        const last = $to.index(depth - 1);
        const sibling = direction < 0 ? first - 1 : last + 1;
        if (sibling < 0 || sibling >= parent.childCount) return false;
        if (!dispatch) return true;
        const node = parent.child(sibling);
        const start = $from.before(depth);
        const end = $to.after(depth);
        // 搬動相鄰的那一塊，選取範圍就會自己跟著原本的內容
        if (direction < 0) tr.insert(end, node).delete(start - node.nodeSize, start);
        else tr.delete(end, end + node.nodeSize).insert(start, node);
        tr.scrollIntoView();
        return true;
      },

      // 和 Google 文件一樣：只清文字樣式與對齊，清單、標題、連結都留著
      clearFormatting: () => ({ state, tr, dispatch }) => {
        const { from, to, empty } = state.selection;
        if (!dispatch) return true;
        const link: MarkType | undefined = state.schema.marks.link;
        if (empty) tr.setStoredMarks([]);
        for (const type of Object.values(state.schema.marks)) if (type !== link) tr.removeMark(from, to, type);
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (blockTypes.includes(node.type.name) && node.attrs.textAlign) tr.setNodeAttribute(pos, "textAlign", null);
        });
        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    const { editor } = this;
    const run = (action: () => unknown) => () => { action(); return true; };
    const step = (delta: number) => run(() => setFontSize(editor, currentFontSize(editor) + delta));
    const tab = (direction: 1 | -1) => () => {
      if (!activeListItem(editor) && editor.isActive("table")) return false;
      editor.commands.changeIndent(direction);
      return true;
    };
    return {
      "Mod-z": run(this.options.onUndo),
      "Mod-y": run(this.options.onRedo),
      "Mod-Shift-z": run(this.options.onRedo),
      "Alt-Shift-5": run(() => editor.commands.toggleStrike()),
      "Mod-Shift-.": step(1),
      "Mod-Shift-,": step(-1),
      "Mod-]": run(() => editor.commands.changeIndent(1)),
      "Mod-[": run(() => editor.commands.changeIndent(-1)),
      "Mod-\\": run(() => editor.commands.clearFormatting()),
      "Mod-k": run(() => openEditorDialog(editor, OPEN_LINK)),
      "Mod-Shift-ArrowUp": run(() => editor.commands.moveBlock(-1)),
      "Mod-Shift-ArrowDown": run(() => editor.commands.moveBlock(1)),
      "Mod-Alt-Enter": () => {
        if (!editor.isActive("taskItem")) return false;
        return editor.commands.updateAttributes("taskItem", { checked: !editor.getAttributes("taskItem").checked });
      },
      "Alt-Enter": () => openLinkAt(editor),
      // Tab 用來縮排，所以留一條只用鍵盤也離得開的路
      Escape: () => editor.commands.blur(),
      Tab: tab(1),
      "Shift-Tab": tab(-1),
      Backspace: () => {
        const { empty, $from } = editor.state.selection;
        if (!empty || $from.parentOffset || !$from.parent.attrs.indent || activeListItem(editor)) return false;
        return editor.commands.changeIndent(-1);
      },
      // 欄位之間像同一份文件，方向鍵可以直接走過去
      ArrowUp: () => focusNeighbour(editor, -1),
      ArrowDown: () => focusNeighbour(editor, 1),
    };
  },

  addInputRules() {
    return [
      markInputRule({ find: /(?:^|\s)(~(?!\s)([^~]+)~)$/, type: this.editor.schema.marks.strike }),
      new InputRule({
        find: /\[([^[\]]+)\]\((https?:\/\/[^\s()]+)\)$/,
        handler: ({ state, range, match }) => {
          state.tr.replaceWith(range.from, range.to,
            state.schema.text(match[1], [state.schema.marks.link.create({ href: match[2] })]));
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("linkEnd"),
        // 游標停在連結尾端時，接著打的字不屬於連結（中文輸入法也適用）
        appendTransaction: (_transactions, _old, state) => {
          const { empty, $from } = state.selection;
          const link = state.schema.marks.link;
          if (!empty || !link || state.storedMarks || !link.isInSet($from.marks())) return null;
          if ($from.nodeAfter && link.isInSet($from.nodeAfter.marks)) return null;
          return state.tr.setStoredMarks(link.removeFromSet($from.marks())).setMeta("addToHistory", false);
        },
      }),
    ];
  },
});

function focusNeighbour(editor: Editor, direction: 1 | -1): boolean {
  const { selection, doc } = editor.state;
  if (!selection.empty || !editor.view.endOfTextblock(direction > 0 ? "down" : "up")) return false;
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const index = $from.index(depth - 1);
    if (index !== (direction > 0 ? $from.node(depth - 1).childCount - 1 : 0)) return false;
  }
  if (!doc.childCount) return false;
  const fields = Array.from(document.querySelectorAll<HTMLElement & { editor?: Editor }>(
    '[data-rich-text-editor][contenteditable="true"]'));
  const next = fields[fields.indexOf(editor.view.dom) + direction]?.editor;
  if (!next) return false;
  return next.commands.focus(direction > 0 ? "start" : "end");
}
