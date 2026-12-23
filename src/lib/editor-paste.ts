import { parseEditorHtml } from "@/lib/editor-html";

/** 取出 #rgb / #rrggbb / rgb() 的三個色版；認不得就回 null。 */
function channels(value: string): number[] | null {
  const probe = document.createElement("span");
  probe.style.color = value;
  const match = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(probe.style.color);
  if (match) return match[4] === "0" ? [255, 255, 255] : match.slice(1, 4).map(Number);
  if (/^(black|windowtext)$/i.test(value)) return [0, 0, 0];
  if (/^(white|transparent)$/i.test(value)) return [255, 255, 255];
  return null;
}

const orderedMarker = /^[(（]?(?:\d+|[a-z]{1,4}|[一二三四五六七八九十]+)[.)）、]/i;

/** Word 的清單貼出來是一般段落加上 mso-list 樣式，還原成真正的巢狀清單。 */
function restoreWordLists(root: DocumentFragment) {
  const level = (element: Element | null) => {
    const match = /mso-list:\s*l\d+\s+level(\d+)/i.exec(element?.getAttribute("style") ?? "");
    return match ? Number(match[1]) : 0;
  };
  let stack: Array<{ level: number; list: HTMLElement }> = [];
  let previous: Element | null = null;
  for (const paragraph of Array.from(root.querySelectorAll("p"))) {
    const depth = level(paragraph);
    if (!depth) continue;
    const marker = Array.from(paragraph.querySelectorAll("span")).find((span) =>
      /mso-list:\s*ignore/i.test(span.getAttribute("style") ?? ""));
    const tag = orderedMarker.test(marker?.textContent?.trim() ?? "") ? "ol" : "ul";
    marker?.remove();
    if (!previous || paragraph.previousElementSibling !== previous) stack = [];
    while (stack.length && stack[stack.length - 1].level > depth) stack.pop();
    let current = stack[stack.length - 1];
    if (!current || current.level < depth) {
      const list = document.createElement(tag);
      if (current?.list.lastElementChild) current.list.lastElementChild.append(list);
      else paragraph.before(list);
      current = { level: depth, list };
      stack.push(current);
    }
    const item = document.createElement("li");
    const text = document.createElement("p");
    text.append(...Array.from(paragraph.childNodes));
    item.append(text);
    current.list.append(item);
    previous = stack[0].list;
    paragraph.remove();
  }
}

function restoreGoogleDocs(root: DocumentFragment) {
  // Google 文件用 <b style="font-weight:normal"> 包住整段，直接解析會全部變粗體
  for (const wrapper of Array.from(root.querySelectorAll<HTMLElement>("b"))) {
    if (/^(normal|400)$/.test(wrapper.style.fontWeight)) wrapper.replaceWith(...Array.from(wrapper.childNodes));
  }
  for (const item of Array.from(root.querySelectorAll('li[role="checkbox"]'))) {
    item.setAttribute("data-type", "taskItem");
    item.setAttribute("data-checked", String(item.getAttribute("aria-checked") === "true"));
    item.querySelector(":scope > img")?.remove();
    item.parentElement?.setAttribute("data-type", "taskList");
  }
  // 巢狀清單是「清單直接放在清單裡」，要移進上一項才讀得懂
  for (const nested of Array.from(root.querySelectorAll("ul > ul, ul > ol, ol > ul, ol > ol"))) {
    if (nested.previousElementSibling?.localName === "li") nested.previousElementSibling.append(nested);
  }
}

/**
 * 整理貼上的內容：先做安全過濾，再比照 Google 文件保留格式。
 * 只拿掉「來源的預設值」（黑字、白底、行高、Google 文件的 Arial 11pt），不然深色模式會看不見。
 */
export function cleanPastedHtml(html: string): string {
  const raw = document.createElement("template");
  raw.innerHTML = html;
  const fromDocs = Boolean(raw.content.querySelector('[id^="docs-internal-guid"]'));
  restoreGoogleDocs(raw.content);
  restoreWordLists(raw.content);

  const template = parseEditorHtml(raw.innerHTML, { keepEditorAttributes: true });
  for (const element of Array.from(template.content.querySelectorAll<HTMLElement>("[style]"))) {
    const { style } = element;
    const color = style.color && channels(style.color);
    if (color && color.every((value) => value <= 64)) style.removeProperty("color");
    const background = style.backgroundColor && channels(style.backgroundColor);
    if (background && background.every((value) => value >= 240)) {
      style.removeProperty("background-color");
      style.removeProperty("background");
    }
    style.removeProperty("line-height");
    if (element.closest("h1,h2,h3,h4,h5,h6")) style.removeProperty("font-size");
    if (fromDocs) {
      if (/^"?arial/i.test(style.fontFamily)) style.removeProperty("font-family");
      if (style.fontSize === "11pt") style.removeProperty("font-size");
    }
    if (!element.getAttribute("style")) element.removeAttribute("style");
  }
  return template.innerHTML;
}

/** 補上 https://、擋掉不能用的協定。回 null 表示不是可用的連結。 */
export function normalizeLinkUrl(input: string): string | null {
  const value = input.trim();
  if (!value || /\s/.test(value)) return null;
  const complete = /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[^/]+:\d+(?:\/|$)/.test(value) ? value
    : /^[^/@]+@[^/@]+\.[^/@]+$/.test(value) ? "mailto:" + value : "https://" + value.replace(/^\/+/, "");
  try {
    const url = new URL(complete);
    if (!["http:", "https:", "mailto:", "tel:"].includes(url.protocol)) return null;
    return url.protocol.startsWith("http") && !url.hostname.includes(".") && url.hostname !== "localhost" ? null : url.href;
  } catch {
    return null;
  }
}
