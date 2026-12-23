import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SENT_TTL_MS, settleSent, trackSent } from "../../src/lib/plan-sync";
import type { LessonPlan } from "../../src/types/plan";

const plan = (value: Partial<LessonPlan>) => ({ id: "p1", content: "舊", ...value }) as LessonPlan;

describe("已送出但還沒反映的欄位", () => {
  it("收到舊內容時保留，收到自己送出的內容後解除", () => {
    const sent = trackSent(null, "p1", { content: "新" }, 0);
    const kept = settleSent(sent, plan({}), 50);
    assert.deepEqual(kept?.fields, { content: "新" });
    assert.equal(settleSent(kept, plan({ content: "新" }), 90), null);
  });

  it("只解除已反映的欄位", () => {
    const sent = trackSent(trackSent(null, "p1", { content: "新" }, 0), "p1", { location: "操場" }, 10);
    assert.deepEqual(settleSent(sent, plan({ content: "新" }), 50)?.fields, { location: "操場" });
  });

  it("比對人員時不受欄位順序影響", () => {
    const sent = trackSent(null, "p1", { leadAssignees: [{ uid: "u", name: "甲" }] }, 0);
    assert.equal(settleSent(sent, plan({ leadAssignees: [{ name: "甲", uid: "u" }] }), 50), null);
  });

  it("updatedAt 和 undefined 不會卡住保護", () => {
    const sent = trackSent(null, "p1", { content: "新", updatedAt: 1, time: undefined }, 0);
    assert.equal(settleSent(sent, plan({ content: "新", updatedAt: 2, time: "10" }), 50), null);
  });

  it("過期或換了教案就放棄，不擋住雲端版本", () => {
    const sent = trackSent(null, "p1", { content: "新" }, 0);
    assert.equal(settleSent(sent, plan({}), SENT_TTL_MS + 1), null);
    assert.equal(settleSent(sent, plan({ id: "p2" }), 50), null);
    assert.deepEqual(trackSent(sent, "p2", { time: "10" }, 60).fields, { time: "10" });
  });
});
