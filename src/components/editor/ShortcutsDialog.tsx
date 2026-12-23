"use client";

import React from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const groups: Array<[string, Array<[string, string]>]> = [
  ["文字", [
    ["粗體／斜體／底線", "Ctrl+B / I / U"], ["刪除線", "Alt+Shift+5"], ["放大／縮小字級", "Ctrl+Shift+. / ,"],
    ["清除格式", "Ctrl+\\"], ["插入或編輯連結", "Ctrl+K"], ["開啟連結", "Alt+Enter 或 Ctrl+點擊"], ["只貼上文字", "Ctrl+Shift+V"],
  ]],
  ["段落", [
    ["內文", "Ctrl+Alt+0"], ["標題 1–3", "Ctrl+Alt+1–3"], ["靠左／置中／靠右／左右對齊", "Ctrl+Shift+L / E / R / J"],
    ["增加／減少縮排", "Tab / Shift+Tab"], ["段落往上／往下移", "Ctrl+Shift+↑ / ↓"],
  ]],
  ["清單", [
    ["編號清單", "Ctrl+Shift+7"], ["項目符號", "Ctrl+Shift+8"], ["核取清單", "Ctrl+Shift+9"], ["勾選／取消勾選", "Ctrl+Alt+Enter"],
  ]],
  ["編輯", [
    ["復原／重做", "Ctrl+Z / Ctrl+Y"], ["插入選單", "在空白處輸入 @ 或 /"], ["離開編輯區", "Esc"], ["這份清單", "Ctrl+/"],
  ]],
  ["邊打邊套用", [
    ["標題", "# 空格"], ["項目符號／編號", "- 空格 / 1. 空格"], ["核取清單", "[] 空格"], ["粗體／斜體／刪除線", "**字** / *字* / ~字~"],
  ]],
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>鍵盤快速鍵</DialogTitle>
          <DialogDescription>和 Google 文件相同。Mac 請把 Ctrl 換成 ⌘，Alt 換成 Option。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {groups.map(([title, rows]) => (
            <section key={title}>
              <h3 className="mb-1 text-sm font-semibold">{title}</h3>
              <dl className="divide-y divide-border text-sm">
                {rows.map(([name, keys]) => (
                  <div key={name} className="flex items-baseline justify-between gap-4 py-1.5">
                    <dt>{name}</dt>
                    <dd className="shrink-0 text-xs text-muted-foreground">{keys}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
