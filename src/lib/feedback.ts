export const FEEDBACK_PATH = "/feedback";
export const FEEDBACK_API = "/api/feedback";
export const FEEDBACK_DESCRIPTION_LIMIT = 1000;
export const FEEDBACK_TRACE_LIMIT = 16;
export const FEEDBACK_TRACE_AGE = 15 * 60 * 1000;

export const feedbackPages = ["home", "login", "plans", "plan-editor", "admin", "settings", "history", "other"] as const;
export const feedbackActions = [
  "open", "tap", "scroll", "swipe", "nav-home", "nav-plans", "nav-admin",
  "nav-timer", "nav-tables", "nav-props", "nav-settings", "home-hero-swipe", "home-timeline-select",
] as const;
export const feedbackKinds = ["manual", "script", "resource", "rejection", "render", "member-listener", "home-reload"] as const;
export const feedbackCategories = ["interrupted", "home-flicker", "navigation", "login", "editor", "other"] as const;

export const feedbackLabels: Record<(typeof feedbackPages)[number] | (typeof feedbackActions)[number], string> = {
  home: "首頁", login: "登入", plans: "教案總覽", "plan-editor": "教案編輯",
  admin: "營務工具", settings: "設定", history: "版本紀錄", other: "其他頁面",
  open: "進入頁面", tap: "點擊", scroll: "捲動", swipe: "滑動",
  "nav-home": "點選首頁", "nav-plans": "點選教案", "nav-admin": "點選營務工具", "nav-settings": "點選設定",
  "nav-timer": "點選計時", "nav-tables": "點選總表", "nav-props": "點選道具",
  "home-hero-swipe": "滑過首頁照片區", "home-timeline-select": "切換首頁營隊時程",
};

export const feedbackCategoryLabels: Record<(typeof feedbackCategories)[number], string> = {
  interrupted: "頁面中斷或重載", navigation: "切換頁面", login: "登入問題", editor: "教案編輯", other: "其他問題",
  "home-flicker": "首頁畫面閃動",
};

export const feedbackKindLabels: Record<(typeof feedbackKinds)[number], string> = {
  manual: "使用者回報", script: "JavaScript 錯誤", resource: "程式資源載入失敗",
  rejection: "非同步錯誤", render: "畫面渲染錯誤", "member-listener": "成員資料連線錯誤",
  "home-reload": "首頁操作後疑似異常重載",
};

export const feedbackFramePattern = /^\/_next\/static\/[a-zA-Z0-9_./%-]+\.(?:js|css)(?::\d{1,8}:\d{1,8})?$/;
export const feedbackCodePattern = /^(?:Error|TypeError|ReferenceError|SyntaxError|RangeError|SecurityError|AbortError|ChunkLoadError|NetworkError|NotAllowedError|[a-z][a-z0-9-]{0,38}(?:\/[a-z][a-z0-9-]{0,38})?)$/;
export const feedbackIdPattern = /^[0-9a-f]{32}$/;

export type FeedbackStep = {
  at: number;
  page: (typeof feedbackPages)[number];
  action: (typeof feedbackActions)[number];
  count: number;
};

export type FeedbackContext = {
  version: string;
  build: string;
  page: FeedbackStep["page"];
  environment: "ios-webview" | "ios-browser" | "ios-installed" | "android-webview" | "android-browser" | "other";
  iosVersion: string;
  app: string;
  trace: FeedbackStep[];
};

export type FeedbackReport = {
  id: string;
  at: number;
  kind: (typeof feedbackKinds)[number];
  context: FeedbackContext;
  category?: (typeof feedbackCategories)[number];
  description?: string;
  code?: string;
  frames?: string[];
};

export type FeedbackRecord = FeedbackReport & {
  receivedAt: number;
};
