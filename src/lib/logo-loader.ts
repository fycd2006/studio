/**
 * LOGO 載入動畫的唯一來源：圖形、樣式和標記。
 *
 * 寫成字串是因為有三個地方要長得一模一樣，中間才接得起來：
 * Service Worker 的啟動頁（src/app/launch，不載 React）、AppSplash、LogoLoader。
 *
 * 每個部位各自一層 <span>，只動 transform 和 opacity，
 * 由瀏覽器的合成執行緒播放，手機忙著跑 JS 時才不會卡住。
 */

/**
 * 開 App 時 LOGO 的直徑（CSS px）。系統靜態圖、啟動頁、啟動動畫、整頁載入共用，換手時才不會忽大忽小。
 * Android 12 以上只露出中央 192dp 的圓，不能超過。改了要重跑 scripts/generate-app-icons.mjs。
 */
export const LOGO_SIZE = 184;
/** 系統靜態圖的底色。亮暗色模式都用這個，暗色由動畫轉過去。 */
export const SPLASH_BACKGROUND = "#FAF8F5";

const BASE = `<circle cx="911" cy="851" r="795" fill="F"/><path fill="#fff" d="M1250 706A490 500 0 0 0 760 205C430 205 215 500 215 850C215 1240 520 1557 911 1557C1310 1557 1600 1240 1602 925A243 243 0 0 0 1360 681Q1305 681 1250 706Z"/>`;
const PARTS = {
  head: `<ellipse cx="762" cy="700" rx="390" ry="400" fill="F"/>`,
  ball: `<circle cx="1358" cy="926" r="150" fill="F"/>`,
  smile: `<path fill="F" d="M1133 1020C1165 1085 1200 1115 1255 1145C1335 1190 1340 1285 1280 1340C1170 1430 1040 1465 911 1465C820 1465 740 1445 670 1415C565 1365 570 1200 715 1190C890 1200 1020 1140 1133 1020Z"/>`,
  dot: `<ellipse cx="436" cy="1143" rx="95" ry="122" transform="rotate(-35 436 1143)" fill="F"/>`,
};
const VIEW_BOX = "116 56 1590 1590";

const gradient = (id: string) =>
  `<defs><radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="1300" cy="880" r="1220"><stop stop-color="#f9b515"/><stop offset=".5" stop-color="#fb8a22"/><stop offset="1" stop-color="#ff472b"/></radialGradient></defs>`;

const svg = (body: string, id: string) =>
  `<svg viewBox="${VIEW_BOX}" aria-hidden="true" focusable="false">${body.replaceAll('"F"', `"url(#${id})"`)}</svg>`;

/** 靜止的 LOGO。照 public/logo.png 描的，原檔 1.17 MB，載入畫面等不起。 */
export const logoSvg = (id: string) => svg(gradient(id) + BASE + Object.values(PARTS).join(""), id);

/** 會動的 LOGO，放在 .ll-mark 裡。 */
export const logoLoaderHtml = (id: string) =>
  `<i class="ll-wave"></i><i class="ll-wave ll-wave-2"></i><span class="ll-body"><span class="ll-layer">${svg(gradient(id) + BASE, id)}</span>${Object.entries(PARTS)
    .map(([name, body]) => `<span class="ll-layer ll-${name}">${svg(body, id)}</span>`)
    .join("")}</span>`;

/** 純 CSS 延遲出現，重新整理用連結：JS 卡住時也要能用。 */
export const SLOW_HTML = `<p>連線比平常慢，還在努力中</p><a href="">重新整理</a>`;

/**
 * 要在第一次繪製前跑。Android 的靜態圖對齊「整個螢幕」的中央，網頁卻不含狀態列和導覽列，
 * 兩者的差是（狀態列高 − 導覽列高）÷ 2。網頁拿不到各自的高度，只知道總和：
 * 網頁延伸到導覽列底下時總和就是狀態列；否則以手勢列 24px 估，
 * 總和大到可能是三鍵導覽時分不出來，就不補，免得補錯方向。
 * iPhone 的網頁本來就蓋滿螢幕，不用補。
 */
export const ALIGN_SCRIPT = `try{if(/Android/.test(navigator.userAgent)&&matchMedia('(display-mode: standalone)').matches){var b=document.createElement('i');b.style.cssText='position:fixed;height:env(safe-area-inset-bottom)';document.body.appendChild(b);var n=b.offsetHeight,t=screen.height-innerHeight;b.remove();var u=n?t/2:t>=72?0:Math.max(0,(t-48)/2);if(t>0&&t<160)document.documentElement.style.setProperty('--ll-up',u+'px')}}catch(e){}`;

/** 第一次繪製前就決定深淺色。ThemeProvider 排在啟動畫面後面，等它會先閃一格淺色。規則要跟它一致。 */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme:dark)').matches))document.documentElement.classList.add('dark')}catch(e){}`;

/** 啟動頁記下動畫從何時開始播，換到正式頁時從同一格接下去 */
export const LOOP_START_KEY = "splash_loop_at";

export const LOGO_LOADER_CSS = `
.ll-page{position:fixed;inset:0;overflow:hidden;background:${SPLASH_BACKGROUND};color:#1f1b18;text-align:center}
.dark .ll-page{background:#0b1012;color:#f1efec}
.ll-mark{position:relative;width:72px;height:72px}
.ll-page>.ll-mark{position:absolute;left:50%;top:calc(50% - var(--ll-up,0px));width:${LOGO_SIZE}px;height:${LOGO_SIZE}px;margin:-${LOGO_SIZE / 2}px 0 0 -${LOGO_SIZE / 2}px}
.ll-body,.ll-layer,.ll-wave{position:absolute;inset:0;display:block}
.ll-layer svg,.ll-still svg{display:block;width:100%;height:100%}
.ll-name,.ll-label{position:absolute;inset-inline:0;top:calc(50% - var(--ll-up,0px) + ${LOGO_SIZE / 2 + 24}px);margin:0}
.ll-name{font-size:18px;font-weight:700;letter-spacing:.06em;animation:ll-fade .3s .25s both}
/* 靜態圖一律是淺底，暗色模式從淺色轉過去，不要閃一下 */
.dark[data-opening] .ll-page{animation:ll-dusk .45s .1s ease-in-out both}
.ll-label{font-size:14px}
.ll-slow{position:absolute;inset-inline:0;bottom:calc(12% + env(safe-area-inset-bottom));font-size:15px;visibility:hidden;animation:ll-show 0s 4s forwards}
.ll-slow p{margin:0}
.ll-slow a{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;color:inherit;font-weight:700;text-decoration:underline;text-underline-offset:4px}
.ll-wave{border-radius:50%;background:#fb8a22;opacity:0}
.ll-head{transform-origin:40.6% 40.5%}
.ll-ball{transform-origin:78.1% 54.7%}
.ll-smile{transform-origin:53.4% 74.5%}
.ll-dot{transform-origin:20.1% 68.4%}
@media (prefers-reduced-motion:no-preference){
.ll-body{animation:ll-breathe 2.4s ease-in-out infinite}
.ll-head,.ll-ball,.ll-smile,.ll-dot{animation:ll-pop 2.4s infinite;will-change:transform}
.ll-ball{animation-delay:.18s}
.ll-smile{animation-delay:.36s}
.ll-dot{animation-delay:.54s}
.ll-wave{animation:ll-wave 2.4s 4s ease-out infinite}
.ll-wave-2{animation-delay:5.2s}
}
@media (prefers-reduced-motion:reduce){.ll-body{animation:ll-dim 3.2s ease-in-out infinite}}
@keyframes ll-fade{from{opacity:0}}
@keyframes ll-dusk{from{background:${SPLASH_BACKGROUND};color:#1f1b18}}
@keyframes ll-breathe{50%{transform:scale(1.04)}}
@keyframes ll-pop{0%,8%{transform:scale(1);animation-timing-function:ease-in}20%{transform:scale(.62);animation-timing-function:cubic-bezier(.2,.9,.3,1.5)}42%,100%{transform:scale(1)}}
@keyframes ll-wave{0%{transform:scale(.95);opacity:.38}80%,100%{transform:scale(1.75);opacity:0}}
@keyframes ll-dim{50%{opacity:.6}}
@keyframes ll-show{to{visibility:visible}}
`;
