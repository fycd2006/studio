import { ALIGN_SCRIPT, LOGO_LOADER_CSS, LOOP_START_KEY, logoLoaderHtml, SLOW_HTML, THEME_SCRIPT } from "@/lib/logo-loader";

/**
 * 從主畫面開啟 App 時的啟動畫面。圖形與循環在 lib/logo-loader，顯示條件與收場在 globals.css 的 .app-splash。
 *
 * 放在 layout 由伺服器送出，所以 JS 還沒載入就看得到；AppShell 準備好後呼叫 dismissSplash()。
 * 切換頁面不會重播（layout 不會重掛），同一次開啟內重新整理也不會（sessionStorage）。
 * 前面已經播過啟動頁（app/launch）時，從它播到的那一格接下去，底色也不再由淺轉深一次。
 */
const BEFORE = `${THEME_SCRIPT}try{var s=sessionStorage,l=+s.getItem('${LOOP_START_KEY}');s.removeItem('${LOOP_START_KEY}');if(Date.now()-l<6e4)window.__loopAt=l;else if(s.getItem('splash_seen'))document.documentElement.dataset.splash='done';if(!window.__loopAt&&!document.documentElement.dataset.splash&&matchMedia('(display-mode: standalone)').matches)document.documentElement.dataset.opening='';s.setItem('splash_seen','1')}catch(e){}${ALIGN_SCRIPT}`;
const AFTER = `try{if(window.__loopAt)document.getElementById('app-splash').getAnimations({subtree:true}).forEach(function(a){a.startTime=window.__loopAt-performance.timeOrigin})}catch(e){}`;

export function AppSplash() {
  return (
    <>
      {/* 放這裡不放 <head>：外掛往 head 插東西時，React 會因為對不上而整頁重畫 */}
      <style
        dangerouslySetInnerHTML={{
          __html: `${LOGO_LOADER_CSS}
.dark[data-opening] .ll-page {
  animation: none;
}
@media (prefers-reduced-motion: reduce) {
  .ll-body,
  .ll-name {
    animation: none;
  }
}`,
        }}
      />
      <script dangerouslySetInnerHTML={{ __html: BEFORE }} />
      <div id="app-splash" className="app-splash ll-page" data-testid="app-splash">
        <div className="app-splash-logo ll-mark" dangerouslySetInnerHTML={{ __html: logoLoaderHtml("splash-logo") }} />
        <p className="ll-name">北科崇德</p>
        <div className="ll-slow" dangerouslySetInnerHTML={{ __html: SLOW_HTML }} />
      </div>
      <script dangerouslySetInnerHTML={{ __html: AFTER }} />
    </>
  );
}
