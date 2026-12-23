import { createLucideIcon } from "lucide-react";

// lucide 沒有這幾個圖示。刪除列／欄：上排（左排）是格子，下面（右邊）打叉
export const DeleteRowIcon = createLucideIcon("DeleteRow", [
  ["rect", { x: "3", y: "3", width: "18", height: "9", rx: "2", key: "cell" }],
  ["path", { d: "M12 3v9", key: "split" }],
  ["path", { d: "m9.5 16 5 5M14.5 16l-5 5", key: "cross" }],
]);
export const DeleteColumnIcon = createLucideIcon("DeleteColumn", [
  ["rect", { x: "3", y: "3", width: "9", height: "18", rx: "2", key: "cell" }],
  ["path", { d: "M3 12h9", key: "split" }],
  ["path", { d: "m16 9.5 5 5M21 9.5l-5 5", key: "cross" }],
]);
/** 右上角變圓的方框 */
export const RoundCornerIcon = createLucideIcon("RoundCorner", [
  ["path", { d: "M4 4h8a8 8 0 0 1 8 8v8", key: "corner" }],
  ["path", { d: "M4 10v.01M4 15v.01M4 20v.01M9 20v.01M14 20v.01", key: "dots" }],
]);
