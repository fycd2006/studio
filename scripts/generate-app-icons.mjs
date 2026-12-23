// 產生主畫面圖示與 iPhone 啟動圖：node scripts/generate-app-icons.mjs（需要 Node 22.18 以上）
// 圖形取自 src/lib/logo-loader.ts，尺寸取自 src/lib/app-icons.ts。
import { mkdirSync, statSync } from "node:fs";
import sharp from "sharp";
import { LOGO_SIZE, logoSvg, SPLASH_BACKGROUND } from "../src/lib/logo-loader.ts";
import { ICON_DIR, startupImages } from "../src/lib/app-icons.ts";

const out = `public${ICON_DIR}`;
mkdirSync(out, { recursive: true });

/** 圓形 LOGO 置中，diameter 是圓的直徑（像素） */
async function draw(file, width, height, diameter, background) {
  const mark = logoSvg("logo").replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" x="${(width - diameter) / 2}" y="${(height - diameter) / 2}" width="${diameter}" height="${diameter}" `);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${background ? `<rect width="100%" height="100%" fill="${background}"/>` : ""}${mark}</svg>`;
  const image = sharp(Buffer.from(svg));
  await (background ? image.flatten({ background }) : image).png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(`${out}/${file}`);
  return statSync(`${out}/${file}`).size;
}

let total = 0;
total += await draw("icon-192.png", 192, 192, 184);
total += await draw("icon-512.png", 512, 512, 490);
// Android 12 以上把整張鋪成 288dp、只露出中央 192dp 的圓，所以圓的比例由 LOGO_SIZE 決定
total += await draw("maskable-1024.png", 1024, 1024, (1024 * LOGO_SIZE) / 288, SPLASH_BACKGROUND);
// iOS 自己切圓角
total += await draw("apple-touch-icon.png", 180, 180, 148, SPLASH_BACKGROUND);
let startup = 0;
for (const { width, height, scale, href } of startupImages) {
  startup += await draw(href.split("/").pop(), width, height, LOGO_SIZE * scale, SPLASH_BACKGROUND);
}
console.log(`圖示 ${(total / 1024).toFixed(0)} KB，啟動圖 ${startupImages.length} 張 ${(startup / 1024).toFixed(0)} KB`);
