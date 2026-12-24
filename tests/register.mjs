// 讓 Node 直接執行 src/ 的 TypeScript：補上 `@/` 別名與省略的 .ts 副檔名。
// 型別由 Node 內建移除，所以不需要另外安裝測試框架（需要 Node 22.18 以上）。
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const src = new URL("../src/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, next) {
    const target = specifier.startsWith("@/") ? src + specifier.slice(2) : specifier;
    if (/^(?:\.|file:)/.test(target)) {
      const url = new URL(`${target}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(url))) return next(url.href, context);
    }
    return next(target, context);
  },
});
