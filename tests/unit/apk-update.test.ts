import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ANDROID_SHELL_VERSION, findApkUpdate, isOlderVersion } from "../../src/lib/apk-update";

const SHELL_FINGERPRINT = "b504b63c5d979371";

/** 會包進 APK 的東西：原生專案、Capacitor 設定與套件版本。 */
function shellFingerprint(): string {
  const files = execFileSync("git", ["ls-files", "android", "capacitor-www", "capacitor.config.ts"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => file && !/\/(androidTest|test)\/|\.gitignore$/.test(file))
    .sort();
  assert.ok(files.length > 20, "找不到 android/ 的檔案");
  const hash = createHash("sha256");
  for (const file of files) {
    const content = readFileSync(file);
    // Windows 簽出會換行，不能算成改過
    const isBinary = content.includes(0);
    hash.update(file).update(isBinary ? content : content.toString("utf8").replaceAll("\r\n", "\n"));
  }
  const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8")) as {
    packages: Record<string, { version: string }>;
  };
  for (const name of Object.keys(packages).filter((key) => /^node_modules\/@capacitor(-firebase)?\//.test(key)).sort()) {
    if (name !== "node_modules/@capacitor/cli") hash.update(`${name}@${packages[name].version}`);
  }
  return hash.digest("hex").slice(0, 16);
}

const release = (tag: string, assets = ["NTUT-CD-Camp-android.apk"], ok = true) =>
  (async () => ({ ok, json: async () => ({ tag_name: tag, assets: assets.map((name) => ({ name })) }) })) as unknown as typeof fetch;

describe("App 更新提醒", () => {
  it("版本逐段比大小，不是比字串；看不懂的不算舊", () => {
    assert.equal(isOlderVersion("2.6.1", "2.6.2"), true);
    assert.equal(isOlderVersion("2.9.0", "2.10.0"), true);
    assert.equal(isOlderVersion("3.0.0", "2.10.5"), false);
    assert.equal(isOlderVersion("2.6.2", "2.6.2"), false);
    assert.equal(isOlderVersion("dev", "2.6.2"), false);
  });

  it("只有網站更新時不打擾，也不去查 GitHub", async () => {
    const never = (() => assert.fail("不該查詢")) as unknown as typeof fetch;
    assert.equal(await findApkUpdate(ANDROID_SHELL_VERSION, never), null);
    assert.equal(await findApkUpdate("99.0.0", never), null);
  });

  it("App 太舊而且新的 APK 已經放上去，才提醒", async () => {
    assert.equal(await findApkUpdate("2.6.1", release("v99.0.0")), "99.0.0");
    assert.equal(await findApkUpdate("2.6.1", release(`v${ANDROID_SHELL_VERSION}`)), ANDROID_SHELL_VERSION);
  });

  it("APK 還沒打包好、沒附檔案或查不到時，都先不提醒", async () => {
    assert.equal(await findApkUpdate("2.6.1", release("v2.6.1")), null);
    assert.equal(await findApkUpdate("2.6.1", release("v99.0.0", ["notes.txt"])), null);
    assert.equal(await findApkUpdate("2.6.1", release("v99.0.0", undefined, false)), null);
  });

  it("App 本身改過，就要一起更新 ANDROID_SHELL_VERSION", () => {
    assert.equal(
      shellFingerprint(),
      SHELL_FINGERPRINT,
      "android/、capacitor.config.ts 或 Capacitor 套件變了，舊 App 要重裝才拿得到。" +
        "把 src/lib/apk-update.ts 的 ANDROID_SHELL_VERSION 改成這次要發的版本，再把上面的新指紋填進 SHELL_FINGERPRINT。",
    );
  });
});
