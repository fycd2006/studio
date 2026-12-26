import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  THEME_COLOR_LIGHT,
  THEME_COLOR_DARK,
  blendHexWithBlackScrim,
  computeEffectiveChrome,
  setBaseThemeChrome,
  pushOverlayScrim,
  popOverlayScrim,
  pushThemeChromeOverride,
  popThemeChromeOverride,
  _resetThemeChromeStateForTest,
} from "../../src/lib/theme-color";

describe("theme-color chrome coordinator", () => {
  beforeEach(() => {
    _resetThemeChromeStateForTest();
  });

  it("blends light surface cleanly under translucent black scrims", () => {
    assert.equal(blendHexWithBlackScrim(THEME_COLOR_LIGHT, 0), "#F7F4F0");
    assert.equal(blendHexWithBlackScrim(THEME_COLOR_LIGHT, 0.5), "#7C7A78");
    assert.equal(blendHexWithBlackScrim(THEME_COLOR_LIGHT, 0.8), "#313130");
    assert.equal(blendHexWithBlackScrim(THEME_COLOR_DARK, 0.5), "#060809");
  });

  it("dims light chrome and flips system scheme to dark when a modal scrim opens", () => {
    setBaseThemeChrome(THEME_COLOR_LIGHT, "light");
    assert.deepEqual(computeEffectiveChrome(), {
      color: "#F7F4F0",
      scheme: "light",
      bottomColor: "#F7F4F0",
      bottomScheme: "light",
    });

    pushOverlayScrim("sheet-1", 0.45);
    const dimmed = computeEffectiveChrome();
    assert.equal(dimmed.color, "#888684");
    assert.equal(dimmed.scheme, "light");

    pushOverlayScrim("dialog-1", 0.8);
    const heavilyDimmed = computeEffectiveChrome();
    assert.equal(heavilyDimmed.scheme, "dark");
    assert.equal(heavilyDimmed.color, "#1B1B1A");

    popOverlayScrim("dialog-1");
    assert.equal(computeEffectiveChrome().color, "#888684");

    popOverlayScrim("sheet-1");
    assert.deepEqual(computeEffectiveChrome(), {
      color: "#F7F4F0",
      scheme: "light",
      bottomColor: "#F7F4F0",
      bottomScheme: "light",
    });
  });

  it("stacks fullscreen overrides (e.g. Saver Mode) cleanly and restores base theme on pop", () => {
    setBaseThemeChrome(THEME_COLOR_DARK, "dark");
    pushThemeChromeOverride("timer-saver", "#000000", "dark");
    assert.deepEqual(computeEffectiveChrome(), {
      color: "#000000",
      scheme: "dark",
      bottomColor: "#000000",
      bottomScheme: "dark",
    });

    pushThemeChromeOverride("timer-saver", "#FFFFFF", "light");
    assert.deepEqual(computeEffectiveChrome(), {
      color: "#FFFFFF",
      scheme: "light",
      bottomColor: "#FFFFFF",
      bottomScheme: "light",
    });

    popThemeChromeOverride("timer-saver");
    assert.deepEqual(computeEffectiveChrome(), {
      color: "#0B1012",
      scheme: "dark",
      bottomColor: "#0B1012",
      bottomScheme: "dark",
    });
  });

  it("keeps the bottom system bar on the bottom sheet's own color instead of the dimmed page", () => {
    let surface = "#FAF8F5";
    const bottom = () => {
      const { bottomColor, bottomScheme } = computeEffectiveChrome();
      return [bottomColor, bottomScheme];
    };
    setBaseThemeChrome(THEME_COLOR_LIGHT, "light");
    pushOverlayScrim("sheet", 0.45, () => surface);
    assert.equal(computeEffectiveChrome().color, "#888684");
    assert.deepEqual(bottom(), ["#FAF8F5", "light"]);

    // 抽屜開著時切換成深色
    surface = "#161A1D";
    assert.deepEqual(bottom(), ["#161A1D", "dark"]);
    surface = "#FFFFFF";

    // 抽屜上面再蓋確認對話框，抽屜本身也變暗
    pushOverlayScrim("dialog", 0.8);
    assert.deepEqual(bottom(), ["#333333", "dark"]);

    popOverlayScrim("dialog");
    popOverlayScrim("sheet");
    assert.deepEqual(bottom(), ["#F7F4F0", "light"]);
  });
});
