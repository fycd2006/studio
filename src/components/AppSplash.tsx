import { LogoMark } from "@/components/LogoMark";

/**
 * 從主畫面開啟 App 時的啟動畫面。樣式與顯示條件在 globals.css 的 .app-splash。
 *
 * 放在 layout 由伺服器送出，所以 JS 還沒載入就看得到；AppShell 準備好後呼叫 dismissSplash()。
 * 切換頁面不會重播（layout 不會重掛），同一次開啟內重新整理也不會（sessionStorage）。
 */
export function AppSplash() {
  return (
    <>
      <script
        dangerouslySetInnerHTML={{
          __html:
            "try{if(sessionStorage.getItem('splash_seen'))document.documentElement.dataset.splash='done';sessionStorage.setItem('splash_seen','1')}catch(e){}",
        }}
      />
      <div id="app-splash" className="app-splash" data-testid="app-splash">
        <div className="app-splash-logo">
          <LogoMark id="splash-logo" />
        </div>
        <p className="app-splash-name">北科崇德</p>
        {/* 純 CSS 延遲出現、用連結重新整理：JS 卡住時也要能用 */}
        <div className="app-splash-slow">
          <p>連線比平常慢，還在努力中</p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- 要整頁重新載入 */}
          <a href="">重新整理</a>
        </div>
      </div>
    </>
  );
}
