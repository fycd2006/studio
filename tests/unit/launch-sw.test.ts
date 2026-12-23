import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

/** 在 Node 裡跑 public/sw.js：從主畫面開 App 時先回啟動頁，再換成網路上最新的頁面。 */
const ORIGIN = "https://camp.test";
type Req = { url: string; cache: string; referrer: string; mode: string; method: string; headers: Headers };

function boot({ installed = true, network = async (_url: string) => new Response("最新頁面") } = {}) {
  const store = new Map<string, Response>([
    ["/launch", new Response("啟動頁")],
    ["/offline.html", new Response("離線頁")],
  ]);
  const key = (r: Req | string) => (typeof r === "string" ? r : r.url).replace(ORIGIN, "");
  const listeners: Record<string, (event: unknown) => void> = {};
  const fetched: unknown[] = [];
  class FakeRequest {
    url: string;
    constructor(url: string, init: object) { this.url = url; Object.assign(this, init); }
  }
  const self = { location: { origin: ORIGIN }, addEventListener: (n: string, f: (event: unknown) => void) => { listeners[n] = f; } };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self, URL, Response, console, Date, Request: FakeRequest,
    caches: {
      has: async () => installed,
      match: async (r: Req | string) => store.get(key(r))?.clone(),
      open: async () => ({ put: async (r: Req, res: Response) => { store.set(key(r), res); }, match: async () => undefined }),
    },
    fetch: (r: Req) => { fetched.push(r); return network(r.url); },
  });
  const get = async (path: string, over: Partial<Req> = {}) => {
    const request = { url: ORIGIN + path, cache: "default", referrer: "", mode: "navigate", method: "GET", headers: new Headers(), ...over };
    let answer: Promise<Response> | undefined;
    listeners.fetch({ request, respondWith: (r: Promise<Response>) => { answer = r; }, waitUntil: (p: Promise<unknown>) => { p.catch(() => {}); } });
    return { text: await (await answer!).text(), request };
  };
  return { get, fetched, listeners };
}

test("開 App 先回啟動頁，重新載入時拿到同一次抓到的最新頁面", async () => {
  const sw = boot();
  const first = await sw.get("/plans?group=a");
  assert.equal(first.text, "啟動頁");
  assert.equal(sw.fetched.length, 1);
  // 瀏覽器重新載入時會取消原本的請求，拿它去抓就會誤跳離線頁
  assert.notEqual(sw.fetched[0], first.request);
  assert.equal((await sw.get("/plans?group=a", { cache: "no-cache" })).text, "最新頁面");
  assert.equal(sw.fetched.length, 1);
});

test("瀏覽器沒標示重新載入時，靠啟動頁的通知認出來", async () => {
  const sw = boot();
  await sw.get("/");
  sw.listeners.message({ data: { type: "LAUNCH_READY" } });
  assert.equal((await sw.get("/")).text, "最新頁面");
});

test("沒安裝 App、站內連結、重新整理、上一頁都不出現啟動頁", async () => {
  assert.equal((await boot({ installed: false }).get("/")).text, "最新頁面");
  for (const over of [{ referrer: ORIGIN + "/feedback" }, { cache: "no-cache" }, { cache: "force-cache" }]) {
    assert.equal((await boot().get("/", over)).text, "最新頁面");
  }
});

test("斷線時換成離線頁", async () => {
  const sw = boot({ network: async () => { throw new TypeError("Failed to fetch"); } });
  assert.equal((await sw.get("/")).text, "啟動頁");
  assert.equal((await sw.get("/", { cache: "no-cache" })).text, "離線頁");
});

test("只有檔名帶雜湊的檔案才先用快取", async () => {
  let n = 0;
  const sw = boot({ network: async () => new Response(`第 ${++n} 次`) });
  const twice = async (path: string) => {
    await sw.get(path, { mode: "no-cors" });
    await new Promise(resolve => setTimeout(resolve, 5));
    return (await sw.get(path, { mode: "no-cors" })).text;
  };
  assert.equal(await twice("/_next/static/chunks/124-f5c99d667ca1576a.js"), "第 1 次");
  assert.equal(await twice("/_next/static/chunks/main-app.js"), "第 3 次");
});
