/** 畫面上接手 LOGO 的位置。啟動動畫結束時，LOGO 會移到這裡。 */
export const SPLASH_TARGET = "data-splash-target";

const LEAVE_MS = 320;

/**
 * 內容可以用了就收掉啟動畫面，不等動畫播完。
 *
 * 狀態放在 <html data-splash>，不放 React state：啟動畫面是伺服器直接送出的，
 * 要在 JS 載入前就看得到，也要讓 CSS 決定要不要顯示。
 */
export function dismissSplash() {
  const root = document.documentElement;
  if (root.dataset.splash) return;
  const splash = document.getElementById("app-splash");
  const logo = splash?.querySelector<HTMLElement>(".app-splash-logo");
  if (!splash || !logo || getComputedStyle(splash).display === "none") {
    root.dataset.splash = "done";
    return;
  }

  // 頁面自己還在整頁載入：啟動畫面留著接下去播，免得 LOGO 飛走又冒出另一個
  if (document.querySelector('[data-loader="fill"]')) {
    requestAnimationFrame(dismissSplash);
    return;
  }

  const target = document.querySelector(`[${SPLASH_TARGET}]`)?.getBoundingClientRect();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (target?.width && !reduced) {
    const from = logo.getBoundingClientRect();
    const x = target.left + target.width / 2 - (from.left + from.width / 2);
    const y = target.top + target.height / 2 - (from.top + from.height / 2);
    logo.style.transform = `translate(${x}px, ${y}px) scale(${target.width / from.width})`;
  } else {
    // 這一頁沒有接手的 LOGO（例如教案編輯頁），跟著底色一起淡出
    logo.style.transition = "opacity 0.2s";
  }
  // 最後才切換：同一次樣式更新裡一起生效，才會用到上面的設定
  root.dataset.splash = "leaving";
  window.setTimeout(() => {
    root.dataset.splash = "done";
    delete root.dataset.opening;
  }, LEAVE_MS);
}
