/**
 * 系統靜態圖（開 App 時，動畫出現前那一張）與主畫面圖示的規格。
 * 圖檔由 scripts/generate-app-icons.mjs 產生，layout 的 <link> 也讀這裡，兩邊才不會對不上。
 *
 * 換圖時要換資料夾名稱：Chrome 看圖示網址有沒有變，決定要不要更新已安裝的 App。
 */
export const ICON_DIR = "/icons/v2";

/** iPhone 直向螢幕：點數寬、點數高、倍率。iOS 要完全吻合才會用，沒有就先顯示空白。 */
export const IPHONE_SCREENS = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [393, 852, 3],
  [428, 926, 3],
  [430, 932, 3],
  [402, 874, 3],
  [420, 912, 3],
  [440, 956, 3],
] as const;

export const startupImages = IPHONE_SCREENS.map(([width, height, scale]) => ({
  width: width * scale,
  height: height * scale,
  scale,
  href: `${ICON_DIR}/startup-${width * scale}x${height * scale}.png`,
  media: `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${scale}) and (orientation: portrait)`,
}));
