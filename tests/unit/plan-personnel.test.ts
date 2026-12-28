import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  indexMemberNicknames,
  mergePlanUpdate,
  withPersonnelNames,
} from "../../src/lib/plan-personnel";
import type { LessonPlan } from "../../src/types/plan";

function makePlan(partial: Partial<LessonPlan> = {}): LessonPlan {
  return {
    id: "plan-1",
    campId: "camp-1",
    ownerId: "u1",
    category: "activity",
    scheduledName: "",
    activityName: "測試教案",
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

describe("教案人員綽號與本名去重", () => {
  const nicknames = new Map<string, string>([
    ["u1", "阿明"],
    ["u2", "小華"],
  ]);
  const realNames = new Map<string, string>([
    ["u1", "王小明"],
    ["u2", "林小華"],
  ]);
  const byName = indexMemberNicknames(nicknames, realNames);

  it("舊教案 leadMember 已換成綽號但 members 殘留本名時，只顯示綽號", () => {
    const plan = makePlan({
      leadMember: "阿明",
      leadAssignees: [{ uid: "u1", name: "阿明" }],
      assistantMember: "",
      assistantAssignees: [],
      members: "王小明",
    });
    const resolved = withPersonnelNames(plan, nicknames, byName, true);
    assert.equal(resolved.leadMember, "阿明");
    assert.equal(resolved.members, "阿明");
  });

  it("已被汙染寫入 members='阿明、王小明' 時，仍能自癒只顯示阿明", () => {
    const plan = makePlan({
      leadMember: "阿明",
      leadAssignees: [{ uid: "u1", name: "阿明" }],
      assistantMember: "",
      assistantAssignees: [],
      members: "阿明、王小明",
    });
    const resolved = withPersonnelNames(plan, nicknames, byName, true);
    assert.equal(resolved.members, "阿明");
  });

  it("other 中有其他成員本名時轉顯示目前綽號，且同 uid 不重複", () => {
    const plan = makePlan({
      leadMember: "阿明",
      leadAssignees: [{ uid: "u1", name: "阿明" }],
      assistantMember: "",
      assistantAssignees: [],
      members: "王小明、林小華、小華",
    });
    const resolved = withPersonnelNames(plan, nicknames, byName, true);
    assert.equal(resolved.members, "阿明、小華");
  });

  it("mergePlanUpdate 傳入 byName 時會一併清掉 members 中殘留的同 uid 舊本名", () => {
    const plan = makePlan({
      leadMember: "王小明",
      leadAssignees: [{ uid: "u1", name: "王小明" }],
      assistantMember: "",
      assistantAssignees: [],
      members: "王小明、林小華",
    });
    const merged = mergePlanUpdate(
      plan,
      { leadMember: "阿明", leadAssignees: [{ uid: "u1", name: "阿明" }] },
      byName,
    );
    assert.equal(merged.leadMember, "阿明");
    assert.equal(merged.members, "阿明、林小華");
  });

  it("同名衝突（無法唯一對應 uid）不會被誤刪", () => {
    const dupNicknames = new Map<string, string>([
      ["u1", "小明"],
      ["u2", "小明"],
    ]);
    const dupIndex = indexMemberNicknames(dupNicknames);
    const plan = makePlan({
      leadMember: "小明",
      leadAssignees: [{ uid: "u1", name: "小明" }],
      assistantMember: "",
      assistantAssignees: [],
      members: "小明、小明",
    });
    const resolved = withPersonnelNames(plan, dupNicknames, dupIndex, true);
    assert.equal(resolved.members, "小明、小明");
  });
});
