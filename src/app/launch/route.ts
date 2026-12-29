import { ALIGN_SCRIPT, LOGO_LOADER_CSS, LOOP_START_KEY, logoLoaderHtml, SLOW_HTML, THEME_SCRIPT } from "@/lib/logo-loader";

export const dynamic = "force-static";

/**
 * 從主畫面開 App 時，Service Worker 先回這一頁（已快取，不用等網路），LOGO 馬上會動。
 * 它立刻重新載入；正式頁回來之前，瀏覽器會讓這一頁繼續動。流程見 public/sw.js。
 *
 * 十秒內又回到這一頁，代表瀏覽器的重新載入沒被 sw.js 認出來：關掉這個功能，避免一直重載。
 */
const SCRIPT = `(function(){
${THEME_SCRIPT}
${ALIGN_SCRIPT}
function go(){location.reload()}
try{
var s=sessionStorage,sw=navigator.serviceWorker;
var a=typeof document.getAnimations==='function'?document.getAnimations()[0]:null;
var now=Date.now(),last=+s.getItem('launch_at');
s.setItem('${LOOP_START_KEY}',String(performance.timeOrigin+(a&&a.startTime!==null?+a.startTime:performance.now())));
s.setItem('launch_at',String(now));
if(now-last<1e4){caches.delete('launch-enabled').then(go,go);return}
if(sw&&sw.controller)sw.controller.postMessage({type:'LAUNCH_READY'});
}catch(e){
try{
caches.delete('launch-enabled').then(go,go);
return;
}catch(ignore){}
}
go();
})()`;

const HTML = `<!DOCTYPE html><html lang="zh-TW" data-opening><head><meta charset="utf-8"><title>NTUT CD Camp</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="color-scheme" content="light dark">
<meta name="theme-color" media="(prefers-color-scheme:light)" content="#F7F4F0"><meta name="theme-color" media="(prefers-color-scheme:dark)" content="#0B1012">
<style>${LOGO_LOADER_CSS}body{margin:0;font-family:system-ui,sans-serif}html{color-scheme:light;background:#f7f4f0}html.dark{color-scheme:dark;background:#0b1012}
@media not all and (display-mode:standalone){.ll-page{display:none}}</style></head>
<body><div class="ll-page"><div class="ll-mark">${logoLoaderHtml("launch-logo")}</div><p class="ll-name">北科崇德</p><div class="ll-slow">${SLOW_HTML}</div></div>
<script>${SCRIPT}</script></body></html>`;

export function GET() {
  return new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
}
