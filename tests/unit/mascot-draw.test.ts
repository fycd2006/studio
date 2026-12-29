import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildPlanDrawItems,
  hexToRgb,
  isLateNightHour,
  parseCustomDrawItems,
  pickNextDrawItem,
  recolorCyanPixel,
} from "../../src/lib/mascot/draw-logic";
import {
  buildCampCountdownReaction,
  isDeepNightHour,
  pickEmberReaction,
  pickMascotReaction,
  pickOtterReaction,
  pickShimaReaction,
  type EmberInteractionKind,
  type OtterInteractionKind,
} from "../../src/lib/mascot/ember-dialogue";
import { pickShimaFlapPose } from "../../src/lib/mascot/shima-enaga-meta";
import {
  DEFAULT_MASCOT_ACCENT_HEX,
  resolveUserGroupAccentHex,
} from "../../src/lib/mascot/mascot-accent";
import {
  computeSafeFloorY,
  pickSafeWanderTarget,
  type RectBox,
} from "../../src/lib/mascot/ember-layout";
import { resolveAvailableMascotId } from "../../src/lib/mascot/mascot-registry";
import type { Group, LessonPlan } from "../../src/types/plan";

const groups: Group[] = [
  { id: "g-act", slug: "activity", nameZh: "活動組", nameEn: "Activity" },
  { id: "g-tch", slug: "teaching", nameZh: "教學組", nameEn: "Teaching" },
  { id: "g-adm", slug: "admin", nameZh: "行政組", nameEn: "Admin" },
];

function makePlan(partial: Partial<LessonPlan> & { id: string }): LessonPlan {
  return {
    campId: "camp-1",
    ownerId: "owner-1",
    category: "activity",
    scheduledName: "",
    activityName: "未命名",
    members: "",
    time: "",
    location: "",
    purpose: "",
    process: "",
    content: "",
    divisionOfLabor: "",
    props: [],
    remarks: "",
    openingClosingRemarks: "",
    googleDocUrl: "",
    order: 0,
    updatedAt: 0,
    ...partial,
  };
}

describe("小炭火拉霸抽籤與寵物邏輯", () => {
  it("buildPlanDrawItems 會清掉 HTML 標籤、依組別篩選並帶出對應色碼", () => {
    const plans: LessonPlan[] = [
      makePlan({ id: "p2", groupId: "g-tch", category: "teaching", activityName: "<p>科學<b>實驗</b></p>", order: 2 }),
      makePlan({ id: "p1", groupId: "g-act", category: "activity", activityName: "破冰遊戲", order: 1 }),
      makePlan({ id: "p3", groupId: "g-act", category: "activity", activityName: "   ", order: 3 }),
    ];

    const all = buildPlanDrawItems(plans, groups, "all");
    assert.equal(all.length, 3);
    assert.equal(all[0].label, "破冰遊戲");
    assert.equal(all[0].colorHex, "#F97316");
    assert.equal(all[1].label, "科學 實驗");
    assert.equal(all[1].colorHex, "#10B981");
    assert.equal(all[2].label, "未命名教案");

    const teachingOnly = buildPlanDrawItems(plans, groups, "teaching");
    assert.equal(teachingOnly.length, 1);
    assert.equal(teachingOnly[0].planId, "p2");
  });

  it("parseCustomDrawItems 會略過空行、去空白並循環配對色彩", () => {
    const items = parseCustomDrawItems("  小隊一 \n\n小隊二\r\n  \n小隊三");
    assert.deepEqual(
      items.map((i) => i.label),
      ["小隊一", "小隊二", "小隊三"],
    );
    assert.equal(items[0].colorHex, "#F97316");
    assert.equal(items[1].colorHex, "#10B981");
    assert.equal(items[2].colorHex, "#3B82F6");
  });

  it("pickNextDrawItem 不重複抽出直到抽完，空清單回傳 null", () => {
    const pool = parseCustomDrawItems("A\nB\nC");
    const first = pickNextDrawItem(pool, [], () => 0.5);
    assert.ok(first);
    assert.equal(first.winner.label, "B");
    assert.equal(first.remainingAfter, 2);

    const second = pickNextDrawItem(pool, [first.winner.id], () => 0);
    assert.ok(second);
    assert.equal(second.winner.label, "A");
    assert.equal(second.remainingAfter, 1);

    const last = pickNextDrawItem(pool, [first.winner.id, second.winner.id], () => 0.99);
    assert.ok(last);
    assert.equal(last.winner.label, "C");
    assert.equal(last.remainingAfter, 0);

    assert.equal(pickNextDrawItem(pool, pool.map((i) => i.id)), null);
    assert.equal(pickNextDrawItem([], []), null);
  });

  it("recolorCyanPixel 只會重新著色天空藍圍巾，不動暖橘身體與咖啡描邊", () => {
    const green = hexToRgb("#10B981");
    const [sr, sg, sb] = recolorCyanPixel(56, 189, 248, green);
    assert.ok(sg > sr && sg > sb, `預期綠色主導，實際 rgb(${sr},${sg},${sb})`);

    const outline = recolorCyanPixel(61, 43, 31, green);
    assert.deepEqual(outline, [61, 43, 31]);

    const body = recolorCyanPixel(255, 176, 103, green);
    assert.deepEqual(body, [255, 176, 103]);
  });

  it("isLateNightHour 正確判斷深夜時段（23:00–05:00）", () => {
    assert.equal(isLateNightHour(23), true);
    assert.equal(isLateNightHour(0), true);
    assert.equal(isLateNightHour(4), true);
    assert.equal(isLateNightHour(5), false);
    assert.equal(isLateNightHour(14), false);
    assert.equal(isLateNightHour(22), false);
  });

  it("resolveAvailableMascotId 僅接受已開放的角色（ember / otter / shima-enaga），其餘退回 ember", () => {
    assert.equal(resolveAvailableMascotId("ember"), "ember");
    assert.equal(resolveAvailableMascotId("otter"), "otter");
    assert.equal(resolveAvailableMascotId("shima-enaga"), "shima-enaga");
    assert.equal(resolveAvailableMascotId("capybara"), "ember");
    assert.equal(resolveAvailableMascotId("unknown"), "ember");
    assert.equal(resolveAvailableMascotId(null), "ember");
  });

  it("recolorCyanPixel 支援小雪球睡眠鳥窩軟墊的淺天青選項，不動暖米白與木枝色", () => {
    const emerald = hexToRgb("#10B981");
    const opts = { minSat: 0.14, minHue: 175, maxHue: 232 };
    const [r, g, b] = recolorCyanPixel(162, 214, 240, emerald, opts);
    assert.ok(g > r && g > b, `預期淺天青軟墊轉為綠色主導，實際 rgb(${r},${g},${b})`);
    assert.deepEqual(recolorCyanPixel(255, 251, 240, emerald, opts), [255, 251, 240]);
    assert.deepEqual(recolorCyanPixel(122, 82, 54, emerald, opts), [122, 82, 54]);
  });

  it("pickShimaFlapPose 正確循環上拍／平展／下拍／平展 4 步拍翅", () => {
    assert.equal(pickShimaFlapPose(0), "bird_flap");
    assert.equal(pickShimaFlapPose(1.5), "bird_flap_mid");
    assert.equal(pickShimaFlapPose(2.9), "bird_flap_down");
    assert.equal(pickShimaFlapPose(3), "bird_flap_mid");
    assert.equal(pickShimaFlapPose(4), "bird_flap");
  });

  it("pickShimaReaction 與 pickMascotReaction('shima-enaga') 回傳正確表情、零 AI 腔並支援去重", () => {
    const banned = ["辛苦了", "加油喔", "最香", "超棒", "儀式感"];
    const expected: Record<OtterInteractionKind, string> = {
      poke: "tickle",
      headPoke: "curious",
      pokePanic: "panic",
      lift: "curious",
      land: "normal",
      stroke: "cozy",
      wake: "sleepy",
      lateNight: "sleepy",
      drawSettled: "happy",
    };

    for (const [kind, expr] of Object.entries(expected) as Array<[OtterInteractionKind, string]>) {
      for (const roll of [0, 0.25, 0.5, 0.75, 0.99]) {
        const res = pickShimaReaction(kind, () => roll);
        assert.ok(res.text.trim().length > 0, `shima:${kind} 不應為空`);
        assert.equal(res.expression, expr, `shima:${kind} 表情應為 ${expr}`);
        for (const word of banned) {
          assert.equal(res.text.includes(word), false, `shima:${kind} 不應包含 ${word}`);
        }
      }
    }

    assert.notEqual(pickShimaReaction("poke", () => 0, "嘿嘿好癢～").text, "嘿嘿好癢～");
    assert.equal(pickMascotReaction("shima-enaga", "lift", () => 0).expression, "curious");
    assert.equal(pickMascotReaction("shima-enaga", "stroke", () => 0).expression, "cozy");
    assert.equal(pickMascotReaction("shima-enaga", "drawSettled", () => 0).expression, "happy");
  });

  it("resolveUserGroupAccentHex 依登入成員當前營隊組別解析全域基底色，缺少資料退回預設橘", () => {
    assert.equal(resolveUserGroupAccentHex(null, "camp-1", groups), DEFAULT_MASCOT_ACCENT_HEX);
    assert.equal(
      resolveUserGroupAccentHex({ campGroups: { "camp-1": ["g-tch"] } }, null, groups),
      DEFAULT_MASCOT_ACCENT_HEX,
    );
    assert.equal(
      resolveUserGroupAccentHex({ campGroups: { "camp-1": ["missing"] } }, "camp-1", groups),
      DEFAULT_MASCOT_ACCENT_HEX,
    );
    assert.equal(
      resolveUserGroupAccentHex({ campGroups: { "camp-1": ["g-act"] } }, "camp-1", groups),
      "#F97316",
    );
    assert.equal(
      resolveUserGroupAccentHex({ campGroups: { "camp-1": ["g-tch"] } }, "camp-1", groups),
      "#10B981",
    );
    assert.equal(
      resolveUserGroupAccentHex({ campGroups: { "camp-1": ["admin"] } }, "camp-1", groups),
      "#3B82F6",
    );
    assert.equal(
      resolveUserGroupAccentHex({ campGroups: { "camp-1": ["missing", "g-adm", "g-tch"] } }, "camp-1", groups),
      "#3B82F6",
    );
  });

  it("pickOtterReaction 與 pickMascotReaction 回傳正確表情、零 AI 腔並支援去重", () => {
    const banned = ["辛苦了", "加油喔", "最香", "超棒", "儀式感"];
    const expected: Record<OtterInteractionKind, string> = {
      poke: "tickle",
      headPoke: "curious",
      pokePanic: "panic",
      lift: "panic",
      land: "normal",
      stroke: "cozy",
      wake: "sleepy",
      lateNight: "sleepy",
      drawSettled: "happy",
    };

    for (const [kind, expr] of Object.entries(expected) as Array<[OtterInteractionKind, string]>) {
      for (const roll of [0, 0.25, 0.5, 0.75, 0.99]) {
        const res = pickOtterReaction(kind, () => roll);
        assert.ok(res.text.trim().length > 0, `otter:${kind} 不應為空`);
        assert.equal(res.expression, expr, `otter:${kind} 表情應為 ${expr}`);
        for (const word of banned) {
          assert.equal(res.text.includes(word), false, `otter:${kind} 不應包含 ${word}`);
        }
      }
    }

    assert.notEqual(pickOtterReaction("poke", () => 0, "肚肚很軟喔").text, "肚肚很軟喔");
    assert.notEqual(pickOtterReaction("drawSettled", () => 0, "掉出來了！").text, "掉出來了！");

    assert.equal(pickMascotReaction("otter", "poke", () => 0).expression, "tickle");
    assert.equal(pickMascotReaction("otter", "stroke", () => 0).expression, "cozy");
    assert.equal(pickMascotReaction("ember", "headPoke", () => 0).expression, "curious");
    assert.equal(pickMascotReaction("ember", "poke", () => 0).expression, "tickle");
    assert.equal(pickMascotReaction("ember", "stroke", () => 0).expression, "cozy");
  });

  it("pickEmberReaction 每種互動都回傳非空短句、正確表情且不含禁用 AI 腔", () => {
    const banned = ["辛苦了", "加油喔", "最香", "超棒", "儀式感"];
    const expected: Record<EmberInteractionKind, string> = {
      poke: "tickle",
      pokePanic: "panic",
      lift: "panic",
      land: "normal",
      stroke: "cozy",
      wake: "sleepy",
      lateNight: "sleepy",
      drawSettled: "happy",
    };

    for (const [kind, expr] of Object.entries(expected) as Array<[EmberInteractionKind, string]>) {
      for (const roll of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9, 0.99]) {
        const res = pickEmberReaction(kind, () => roll);
        assert.ok(res.text.trim().length > 0, `${kind} 不應為空`);
        assert.equal(res.expression, expr, `${kind} 表情應為 ${expr}`);
        for (const word of banned) {
          assert.equal(res.text.includes(word), false, `${kind} 不應包含 ${word}`);
        }
      }
    }

    assert.notEqual(pickEmberReaction("poke", () => 0, "欸").text, "欸");
    assert.notEqual(pickEmberReaction("drawSettled", () => 0, "就這組").text, "就這組");
  });

  it("isDeepNightHour 正確判斷 00:00–05:00 深夜區間", () => {
    assert.equal(isDeepNightHour(0), true);
    assert.equal(isDeepNightHour(2), true);
    assert.equal(isDeepNightHour(4), true);
    assert.equal(isDeepNightHour(5), false);
    assert.equal(isDeepNightHour(12), false);
    assert.equal(isDeepNightHour(23), false);
  });

  it("buildCampCountdownReaction 依真實里程碑回傳倒數與對應表情", () => {
    const today = new Date(2026, 6, 10, 12, 0, 0).getTime();

    assert.equal(buildCampCountdownReaction(null, today), null);
    assert.equal(
      buildCampCountdownReaction({ campStartDate: "2026-07-01", campEndDate: "2026-07-05" }, today),
      null,
    );
    assert.deepEqual(
      buildCampCountdownReaction({ meeting2StartDate: "2026-07-15" }, today),
      { text: "離二收剩 5 天", expression: "curious", durationMs: 2600 },
    );
    assert.deepEqual(
      buildCampCountdownReaction({ meeting2StartDate: "2026-07-13" }, today),
      { text: "剩 3 天二收", expression: "panic", durationMs: 2600 },
    );
    assert.deepEqual(
      buildCampCountdownReaction({ trainingStartDate: "2026-07-09", trainingEndDate: "2026-07-12" }, today),
      { text: "集訓第 2 天", expression: "happy", durationMs: 2600 },
    );
    assert.deepEqual(
      buildCampCountdownReaction({ campStartDate: "2026-07-12", campEndDate: "2026-07-15" }, today),
      { text: "剩 2 天營期", expression: "panic", durationMs: 2600 },
    );
    assert.deepEqual(
      buildCampCountdownReaction({ campStartDate: "2026-07-10", campEndDate: "2026-07-13" }, today),
      { text: "營期第 1 天", expression: "happy", durationMs: 2600 },
    );
    assert.deepEqual(
      buildCampCountdownReaction({ campStartDate: "2026-07-09", campEndDate: "2026-07-13" }, today),
      { text: "營期第 2 天", expression: "happy", durationMs: 2600 },
    );
  });

  it("computeSafeFloorY 與 pickSafeWanderTarget 避開底部導覽列、工具列與懸浮按鈕", () => {
    const centeredDock: RectBox = {
      left: 360,
      top: 640,
      right: 920,
      bottom: 700,
      width: 560,
      height: 60,
    };
    const mobileBar: RectBox = {
      left: 0,
      top: 780,
      right: 390,
      bottom: 844,
      width: 390,
      height: 64,
    };
    const editFab: RectBox = {
      left: 318,
      top: 750,
      right: 374,
      bottom: 806,
      width: 56,
      height: 56,
    };

    assert.equal(computeSafeFloorY(120, 1280, 720, [centeredDock]), 702);
    assert.equal(computeSafeFloorY(500, 1280, 720, [centeredDock]), 640);
    assert.equal(computeSafeFloorY(350, 390, 844, [mobileBar, editFab]), 750);
    assert.equal(computeSafeFloorY(100, 390, 844, [mobileBar, editFab]), 780);

    const floorTarget = pickSafeWanderTarget(390, 844, 104, [mobileBar, editFab], null, () => 0.8);
    assert.ok(floorTarget.y <= 780, `預期在工具列上方，實際 y=${floorTarget.y}`);
    assert.equal(floorTarget.perchFrac, null);

    const dockTarget = pickSafeWanderTarget(1280, 720, 140, [centeredDock], centeredDock, () => 0.2);
    assert.equal(dockTarget.y, 640);
    assert.ok(dockTarget.perchFrac !== null && dockTarget.perchFrac >= 0.15 && dockTarget.perchFrac <= 0.85);
  });
});
