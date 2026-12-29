import assert from "node:assert/strict";
import { describe, it } from "node:test";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import type {
  CampSchedule,
  ScheduleDay,
  ScheduleSlot,
  ScheduleSubItem,
} from "../../src/types/schedule";
import { applySlotEdit, insertByTime } from "../../src/lib/schedule-edit";
import { exportScheduleDocx, exportScheduleXlsx } from "../../src/lib/schedule-export";
import {
  hasDuplicateScheduleIds,
  mergeSchedule,
  mergeSlotEdit,
  reassignScheduleDayIds,
  sameScheduleContent,
  settleWrite,
} from "../../src/lib/schedule-merge";

function makeSub(
  id: string,
  overrides: Partial<ScheduleSubItem> = {},
): ScheduleSubItem {
  return {
    id,
    title: id,
    assignee: "",
    location: "",
    remarks: "",
    ...overrides,
  };
}

function makeSlot(
  id: string,
  startMinutes: number,
  durationMinutes: number | null,
  overrides: Partial<ScheduleSlot> = {},
): ScheduleSlot {
  return {
    id,
    startMinutes,
    durationMinutes,
    title: id,
    assignee: "",
    location: "",
    remarks: "",
    color: "none",
    ...overrides,
  };
}

function makeDay(
  id: string,
  slots: ScheduleSlot[],
  overrides: Partial<ScheduleDay> = {},
): ScheduleDay {
  return {
    id,
    phase: "camp",
    label: id,
    slots,
    ...overrides,
  };
}

function makeSchedule(
  days: ScheduleDay[],
  overrides: Partial<CampSchedule> = {},
): CampSchedule {
  return {
    campId: "camp-1",
    ownerId: "owner-1",
    campNotes: "",
    days,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("reassignScheduleDayIds", () => {
  const source = makeDay("day-1", [
    makeSlot("slot-1", 540, 30, {
      subItems: [makeSub("sub-1")],
      rotation: { isRotation: true, linkedTableId: "table", roundMinutes: 10 },
    }),
  ]);

  it("連續匯入同一份流程，編輯或刪除其中一天不影響另一天", () => {
    const first = reassignScheduleDayIds([source], []);
    const second = reassignScheduleDayIds([source], first);
    const days = [...first, ...second];
    assert.equal(hasDuplicateScheduleIds(days), false);
    const ids = [source, ...days].flatMap((day) => [
      day.id, day.slots[0].id, day.slots[0].subItems![0].id,
    ]);
    assert.equal(new Set(ids).size, 9);

    const base = makeSchedule(days);
    const edited = makeSchedule(days.map((day) =>
      day.id === first[0].id ? { ...day, label: "修改" } : day,
    ));
    const result = mergeSchedule(base, edited, base);
    assert.equal(result.days[0].label, "修改");
    assert.deepEqual(result.days[1], second[0]);
    const removed = makeSchedule(days.filter((day) => day.id !== first[0].id));
    assert.deepEqual(mergeSchedule(base, removed, base).days, second);
  });

  it("覆寫時也會修復來源內部重複的三層 ID", () => {
    const input = [source, source];
    assert.equal(hasDuplicateScheduleIds(input), true);
    const days = reassignScheduleDayIds(input, []);
    assert.equal(days.length, 2);
    assert.equal(hasDuplicateScheduleIds(days), false);
    assert.notEqual(days[0].slots[0].id, days[1].slots[0].id);
    assert.notEqual(days[0].slots[0].subItems![0].id, days[1].slots[0].subItems![0].id);
  });

  it("預設保留連結，跨營隊複製只解除表格連結", () => {
    const [copy] = reassignScheduleDayIds([source], [], { unlinkRotation: true });
    const [imported] = reassignScheduleDayIds([source], []);
    assert.deepEqual(copy.slots[0].rotation, {
      isRotation: true, linkedTableId: null, roundMinutes: 10,
    });
    assert.equal(imported.slots[0].rotation?.linkedTableId, "table");
    assert.equal(source.slots[0].rotation?.linkedTableId, "table");
  });

  it("跨天重複時段或子項目也會攔下", () => {
    const slot = source.slots[0];
    assert.ok(hasDuplicateScheduleIds([source, makeDay("d2", [makeSlot(slot.id, 600, 30)])]));
    assert.ok(hasDuplicateScheduleIds([
      source, makeDay("d2", [makeSlot("s2", 600, 30, { subItems: [makeSub("sub-1")] })]),
    ]));
  });
});

describe("mergeSchedule", () => {
  it("merges different fields of the same slot (including rotation keys)", () => {
    const base = makeSchedule([
      makeDay("d1", [
        makeSlot("s1", 540, 60, {
          title: "闖關",
          assignee: "小明",
          location: "操場",
          remarks: "舊備註",
          rotation: { isRotation: true, roundMinutes: 10, whistleRule: "一短哨" },
        }),
      ]),
    ]);
    const local = makeSchedule(
      [
        makeDay("d1", [
          {
            ...base.days[0].slots[0],
            title: "科學闖關",
            rotation: { isRotation: true, roundMinutes: 15, whistleRule: "一短哨" },
          },
        ]),
      ],
      { updatedAt: 2000, updatedBy: "u-local" },
    );
    const remote = makeSchedule(
      [
        makeDay("d1", [
          {
            ...base.days[0].slots[0],
            location: "大禮堂",
            remarks: "雨備室內",
            rotation: { isRotation: true, roundMinutes: 10, whistleRule: "兩短哨換關" },
          },
        ]),
      ],
      { updatedAt: 3000, updatedBy: "u-remote" },
    );

    const merged = mergeSchedule(base, local, remote);
    const slot = merged.days[0].slots[0];
    assert.equal(slot.title, "科學闖關");
    assert.equal(slot.assignee, "小明");
    assert.equal(slot.location, "大禮堂");
    assert.equal(slot.remarks, "雨備室內");
    assert.deepEqual(slot.rotation, {
      isRotation: true,
      roundMinutes: 15,
      whistleRule: "兩短哨換關",
    });
    assert.equal(merged.updatedAt, 3000);
    assert.equal(merged.updatedBy, "u-remote");
  });

  it("merges edits on different slots and campNotes vs slot", () => {
    const base = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "報到" }),
          makeSlot("s2", 570, 60, { title: "始業式" }),
        ]),
      ],
      { campNotes: "舊提醒" },
    );
    const local = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "隊員報到" }),
          makeSlot("s2", 570, 60, { title: "始業式" }),
        ]),
      ],
      { campNotes: "準時集合" },
    );
    const remote = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "報到" }),
          makeSlot("s2", 570, 60, { title: "開幕典禮" }),
        ]),
      ],
      { campNotes: "舊提醒" },
    );

    const merged = mergeSchedule(base, local, remote);
    assert.equal(merged.campNotes, "準時集合");
    assert.equal(merged.days[0].slots[0].title, "隊員報到");
    assert.equal(merged.days[0].slots[1].title, "開幕典禮");
  });

  it("preserves later slot title edit when the other admin extends an earlier slot", () => {
    const baseSlots = [
      makeSlot("s1", 540, 30, { title: "報到" }),
      makeSlot("s2", 570, 60, { title: "始業式" }),
      makeSlot("s3", 630, 60, { title: "破冰" }),
    ];
    const base = makeSchedule([makeDay("d1", baseSlots)]);
    const shiftedSlots = applySlotEdit(baseSlots, { ...baseSlots[0], durationMinutes: 45 });
    const editedSlots = baseSlots.map((s) =>
      s.id === "s3" ? { ...s, title: "大地破冰" } : s,
    );

    const mergedA = mergeSchedule(
      base,
      makeSchedule([makeDay("d1", shiftedSlots)]),
      makeSchedule([makeDay("d1", editedSlots)]),
    );
    assert.deepEqual(
      mergedA.days[0].slots.map((s) => [s.id, s.startMinutes, s.durationMinutes, s.title]),
      [
        ["s1", 540, 45, "報到"],
        ["s2", 585, 60, "始業式"],
        ["s3", 645, 60, "大地破冰"],
      ],
    );

    const mergedB = mergeSchedule(
      base,
      makeSchedule([makeDay("d1", editedSlots)]),
      makeSchedule([makeDay("d1", shiftedSlots)]),
    );
    assert.ok(sameScheduleContent(mergedA, mergedB));
  });

  it("merges moving a slot to another day with editing its title into one slot", () => {
    const s1 = makeSlot("s1", 540, 30, { title: "報到" });
    const s2 = makeSlot("s2", 600, 60, { title: "破冰" });
    const s3 = makeSlot("s3", 540, 30, { title: "晨操" });
    const base = makeSchedule([makeDay("d1", [s1, s2]), makeDay("d2", [s3])]);

    const localMoved = makeSchedule([
      makeDay("d1", [s1]),
      makeDay("d2", insertByTime([s3], s2)),
    ]);
    const remoteEdited = makeSchedule([
      makeDay("d1", [s1, { ...s2, title: "超級破冰", location: "禮堂" }]),
      makeDay("d2", [s3]),
    ]);

    const merged1 = mergeSchedule(base, localMoved, remoteEdited);
    assert.deepEqual(merged1.days[0].slots.map((s) => s.id), ["s1"]);
    assert.deepEqual(merged1.days[1].slots.map((s) => s.id), ["s3", "s2"]);
    assert.equal(merged1.days[1].slots[1].title, "超級破冰");
    assert.equal(merged1.days[1].slots[1].location, "禮堂");

    // 互換左右側（遠端搬移、本機改標題）結果內容一致
    const merged2 = mergeSchedule(base, remoteEdited, localMoved);
    assert.ok(sameScheduleContent(merged1, merged2));
  });

  it("honors delete when the other side only shifted times, but keeps slot if content changed", () => {
    const baseSlots = [
      makeSlot("s1", 540, 30, { title: "報到" }),
      makeSlot("s2", 570, 30, { title: "破冰" }),
      makeSlot("s3", 600, 30, { title: "闖關" }),
    ];
    const base = makeSchedule([makeDay("d1", baseSlots)]);

    // Delete vs time shift -> deleted
    const localDeleted = makeSchedule([makeDay("d1", [baseSlots[0], baseSlots[2]])]);
    const remoteShifted = makeSchedule([
      makeDay("d1", applySlotEdit(baseSlots, { ...baseSlots[0], durationMinutes: 40 })),
    ]);
    const mergedDeleted = mergeSchedule(base, localDeleted, remoteShifted);
    assert.deepEqual(mergedDeleted.days[0].slots.map((s) => s.id), ["s1", "s3"]);
    assert.equal(mergedDeleted.days[0].slots[0].durationMinutes, 40);
    assert.equal(mergedDeleted.days[0].slots[1].startMinutes, 610);

    // Delete vs title edit -> kept
    const remoteTitleEdited = makeSchedule([
      makeDay(
        "d1",
        baseSlots.map((s) => (s.id === "s2" ? { ...s, title: "重點破冰" } : s)),
      ),
    ]);
    const mergedKept = mergeSchedule(base, localDeleted, remoteTitleEdited);
    assert.deepEqual(mergedKept.days[0].slots.map((s) => s.id), ["s1", "s2", "s3"]);
    assert.equal(mergedKept.days[0].slots[1].title, "重點破冰");

    // 反向：遠端刪除、本機改標題 -> 保留
    const mergedKeptReverse = mergeSchedule(base, remoteTitleEdited, localDeleted);
    assert.deepEqual(mergedKeptReverse.days[0].slots.map((s) => s.id), ["s1", "s2", "s3"]);
    assert.equal(mergedKeptReverse.days[0].slots[1].title, "重點破冰");
  });

  it("keeps slots added on both sides and sorts ascending days by startMinutes", () => {
    const s1 = makeSlot("s1", 540, 30, { title: "報到" });
    const base = makeSchedule([makeDay("d1", [s1])]);
    const local = makeSchedule([
      makeDay("d1", [s1, makeSlot("s-local", 660, 30, { title: "點心" })]),
    ]);
    const remote = makeSchedule([
      makeDay("d1", [s1, makeSlot("s-remote", 600, 30, { title: "合照" })]),
    ]);

    const merged = mergeSchedule(base, local, remote);
    assert.deepEqual(
      merged.days[0].slots.map((s) => [s.id, s.startMinutes]),
      [
        ["s1", 540],
        ["s-remote", 600],
        ["s-local", 660],
      ],
    );
  });

  it("keeps sub-items added on both sides and merges sub-item edits/deletes", () => {
    const sub1 = makeSub("sub1", { title: "Walk", remarks: "走走廊" });
    const base = makeSchedule([
      makeDay("d1", [makeSlot("s1", 540, 60, { subItems: [sub1] })]),
    ]);
    const local = makeSchedule([
      makeDay("d1", [
        makeSlot("s1", 540, 60, {
          subItems: [
            { ...sub1, title: "Walk A" },
            makeSub("sub-l", { title: "準備道具" }),
          ],
        }),
      ]),
    ]);
    const remote = makeSchedule([
      makeDay("d1", [
        makeSlot("s1", 540, 60, {
          subItems: [
            { ...sub1, remarks: "靠右走" },
            makeSub("sub-r", { title: "帶隊洗手" }),
          ],
        }),
      ]),
    ]);

    const merged = mergeSchedule(base, local, remote);
    const subs = merged.days[0].slots[0].subItems ?? [];
    assert.equal(subs.length, 3);
    assert.equal(subs[0].title, "Walk A");
    assert.equal(subs[0].remarks, "靠右走");
    assert.deepEqual(
      subs.map((s) => s.id).sort(),
      ["sub-l", "sub-r", "sub1"],
    );
  });

  it("merges reorder vs edit cleanly", () => {
    const s1 = makeSlot("s1", 540, 30, { title: "甲" });
    const s2 = makeSlot("s2", 570, 30, { title: "乙" });
    const s3 = makeSlot("s3", 600, 30, { title: "丙" });
    const base = makeSchedule([makeDay("d1", [s1, s2, s3])]);

    // 本機調換順序（並重算時間），遠端修改其中一筆標題
    const localReordered = makeSchedule([
      makeDay("d1", [
        { ...s2, startMinutes: 540 },
        { ...s1, startMinutes: 570 },
        s3,
      ]),
    ]);
    const remoteEdited = makeSchedule([
      makeDay("d1", [s1, { ...s2, title: "乙（更新）" }, s3]),
    ]);

    const merged = mergeSchedule(base, localReordered, remoteEdited);
    assert.deepEqual(
      merged.days[0].slots.map((s) => [s.id, s.startMinutes, s.title]),
      [
        ["s2", 540, "乙（更新）"],
        ["s1", 570, "甲"],
        ["s3", 600, "丙"],
      ],
    );
  });

  it("handles day deletion vs edits, additions, moves, and time-only shifts", () => {
    const s1 = makeSlot("s1", 540, 30, { title: "報到" });
    const s2 = makeSlot("s2", 570, 30, { title: "破冰" });
    const s3 = makeSlot("s3", 540, 30, { title: "晨操" });
    const base = makeSchedule([
      makeDay("d1", [s1, s2], { label: "Day 1" }),
      makeDay("d2", [s3], { label: "Day 2" }),
    ]);
    const localDeleteD2 = makeSchedule([makeDay("d1", [s1, s2], { label: "Day 1" })]);

    // 另一側只平移 d2 時段時間 -> d2 仍被刪除
    const remoteShiftD2 = makeSchedule([
      base.days[0],
      makeDay("d2", [{ ...s3, startMinutes: 600 }], { label: "Day 2" }),
    ]);
    const mergedShift = mergeSchedule(base, localDeleteD2, remoteShiftD2);
    assert.deepEqual(mergedShift.days.map((d) => d.id), ["d1"]);

    // 另一側改 d2 欄位 -> d2 保留
    const remoteRenameD2 = makeSchedule([
      base.days[0],
      makeDay("d2", [s3], { label: "Day 2 雨備" }),
    ]);
    const mergedRename = mergeSchedule(base, localDeleteD2, remoteRenameD2);
    assert.deepEqual(mergedRename.days.map((d) => [d.id, d.label]), [
      ["d1", "Day 1"],
      ["d2", "Day 2 雨備"],
    ]);

    // 另一側修改 d2 裡面的時段內容 -> d2 與該時段都保留
    const remoteEditSlotInD2 = makeSchedule([
      base.days[0],
      makeDay("d2", [{ ...s3, title: "早操加長版" }], { label: "Day 2" }),
    ]);
    const mergedEditSlot = mergeSchedule(base, localDeleteD2, remoteEditSlotInD2);
    assert.deepEqual(mergedEditSlot.days.map((d) => d.id), ["d1", "d2"]);
    assert.equal(mergedEditSlot.days[1].slots[0].title, "早操加長版");

    // 另一側把 s2 搬進 d2 -> d2 保留且 s2 落在 d2
    const remoteMoveIntoD2 = makeSchedule([
      makeDay("d1", [s1], { label: "Day 1" }),
      makeDay("d2", [s3, s2], { label: "Day 2" }),
    ]);
    const mergedMove = mergeSchedule(base, localDeleteD2, remoteMoveIntoD2);
    assert.deepEqual(mergedMove.days.map((d) => d.id), ["d1", "d2"]);
    assert.deepEqual(mergedMove.days[1].slots.map((s) => s.id), ["s2"]);
  });

  it("survives broken data with duplicate/missing ids and non-array fields without throwing or dropping", () => {
    const dupA = makeSlot("dup", 540, 30, { title: "第一筆" });
    const dupB = makeSlot("dup", 570, 30, { title: "第二筆" });
    const noId = { ...makeSlot("", 600, 30, { title: "無 ID" }), id: undefined } as unknown as ScheduleSlot;

    const base = makeSchedule([makeDay("d1", [dupA, dupB, noId])]);
    const local = makeSchedule([
      makeDay("d1", [{ ...dupA, title: "第一筆改" }, dupB, noId]),
    ]);
    const remote = makeSchedule([
      makeDay("d1", [dupA, { ...dupB, location: "教室" }, { ...noId, remarks: "備註" }]),
    ]);

    const merged = mergeSchedule(base, local, remote);
    assert.equal(merged.days[0].slots.length, 3);
    assert.equal(merged.days[0].slots[0].title, "第一筆改");
    assert.equal(merged.days[0].slots[1].location, "教室");
    assert.equal(merged.days[0].slots[2].remarks, "備註");

    // 非陣列的 days / slots 視為空陣列且不拋錯
    const broken = {
      campId: "c1",
      ownerId: "o1",
      campNotes: "n",
      days: null,
      updatedAt: 1,
    } as unknown as CampSchedule;
    const brokenDay = makeSchedule([
      { id: "d1", phase: "camp", label: "Day 1", slots: null } as unknown as ScheduleDay,
    ]);
    assert.doesNotThrow(() => mergeSchedule(broken, brokenDay, base));
    assert.equal(mergeSchedule(broken, broken, base).days[0].slots.length, 3);
  });

  it("satisfies merge identities and never mutates inputs", () => {
    const b = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "報到", subItems: [makeSub("sub1", { title: "Walk" })] }),
          makeSlot("s2", 570, 60, { title: "破冰" }),
        ]),
      ],
      { campNotes: "base notes", updatedAt: 100 },
    );
    const l = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 45, { title: "報到（改）", subItems: [] }),
          makeSlot("s3", 600, 30, { title: "新項目" }),
        ]),
      ],
      { campNotes: "local notes", updatedAt: 200 },
    );
    const r = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s2", 570, 60, { title: "破冰（改）" }),
          makeSlot("s1", 540, 30, { title: "報到", subItems: [makeSub("sub1", { title: "Walk 2" })] }),
        ]),
        makeDay("d2", [makeSlot("s4", 540, 30, { title: "第二天" })]),
      ],
      { campNotes: "remote notes", updatedAt: 300 },
    );

    const snapB = JSON.stringify(b);
    const snapL = JSON.stringify(l);
    const snapR = JSON.stringify(r);

    assert.ok(sameScheduleContent(mergeSchedule(b, b, r), r));
    assert.ok(sameScheduleContent(mergeSchedule(b, l, b), l));
    assert.ok(sameScheduleContent(mergeSchedule(b, l, l), l));
    assert.ok(sameScheduleContent(mergeSchedule(b, r, r), r));

    assert.equal(JSON.stringify(b), snapB);
    assert.equal(JSON.stringify(l), snapL);
    assert.equal(JSON.stringify(r), snapR);
  });

  it("keeps the other admin's edit when rebasing undo history snapshots", () => {
    const base = makeSchedule([
      makeDay("d1", [
        makeSlot("s1", 540, 30, { title: "報到" }),
        makeSlot("s2", 570, 60, { title: "破冰" }),
      ]),
    ]);

    // 管理員 A 修改 s1，原本的 base 進入復原堆疊
    let past = [base];
    let draft = makeSchedule([
      makeDay("d1", [
        makeSlot("s1", 540, 30, { title: "大廳報到" }),
        makeSlot("s2", 570, 60, { title: "破冰" }),
      ]),
    ]);

    // 管理員 B 修改 s2 並寫入雲端
    const remote = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "報到" }),
          makeSlot("s2", 570, 60, { title: "超級破冰" }),
        ]),
      ],
      { updatedAt: 2000 },
    );

    // rebase(base, remote)
    past = past.map((snap) => mergeSchedule(base, snap, remote));
    draft = mergeSchedule(base, draft, remote);

    assert.equal(draft.days[0].slots[0].title, "大廳報到");
    assert.equal(draft.days[0].slots[1].title, "超級破冰");

    // 管理員 A 按下復原：只還原自己的 s1，保留管理員 B 的 s2
    const afterUndo = past[past.length - 1];
    assert.equal(afterUndo.days[0].slots[0].title, "報到");
    assert.equal(afterUndo.days[0].slots[1].title, "超級破冰");
  });
});

describe("settleWrite", () => {
  const empty = makeSchedule([], { updatedAt: 0 });

  function applyRebases(
    snapshots: CampSchedule[],
    rebases: Array<[CampSchedule, CampSchedule]>,
  ): CampSchedule[] {
    return rebases.reduce(
      (acc, [from, to]) => acc.map((snap) => mergeSchedule(from, snap, to)),
      snapshots,
    );
  }

  it("keeps old value in undo snapshot when our own committed snapshot arrives before tx resolves", () => {
    const base = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "舊標題" }),
          makeSlot("s2", 570, 60, { title: "破冰" }),
        ]),
      ],
      { updatedAt: 1000 },
    );
    const sent = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "我的新標題" }),
          makeSlot("s2", 570, 60, { title: "破冰" }),
        ]),
      ],
      { updatedAt: 1500 },
    );
    const merged = makeSchedule(sent.days, { updatedAt: 2000, updatedBy: "u-a" });
    // onSnapshot 在 runTransaction resolve 前先送回我們自己剛提交的版本
    const heldOwnSnapshot = makeSchedule(merged.days, { updatedAt: 2000, updatedBy: "u-a" });

    const settled = settleWrite({ base, sent, merged, held: heldOwnSnapshot, empty });
    assert.equal(settled.rebases.length, 1);
    assert.equal(settled.nextBase, merged);

    const [undoSnap] = applyRebases([base], settled.rebases);
    assert.equal(undoSnap.days[0].slots[0].title, "舊標題");
    assert.equal(undoSnap.days[0].slots[1].title, "破冰");
  });

  it("keeps our old value plus the other person's edit when they save after us while our write is in flight", () => {
    const base = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "舊標題" }),
          makeSlot("s2", 570, 60, { title: "破冰" }),
        ]),
      ],
      { updatedAt: 1000 },
    );
    const sent = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "我的新標題" }),
          makeSlot("s2", 570, 60, { title: "破冰" }),
        ]),
      ],
      { updatedAt: 1500 },
    );
    const merged = makeSchedule(sent.days, { updatedAt: 2000, updatedBy: "u-a" });
    // 另一位管理員緊接著在我們的交易之後寫入，snapshot 先回來
    const heldAfterMe = makeSchedule(
      [
        makeDay("d1", [
          makeSlot("s1", 540, 30, { title: "我的新標題" }),
          makeSlot("s2", 570, 60, { title: "別人的新破冰" }),
        ]),
      ],
      { updatedAt: 2500, updatedBy: "u-b" },
    );

    const settled = settleWrite({ base, sent, merged, held: heldAfterMe, empty });
    assert.equal(settled.rebases.length, 2);
    assert.equal(settled.nextBase, heldAfterMe);

    const [undoSnap] = applyRebases([base], settled.rebases);
    assert.equal(undoSnap.days[0].slots[0].title, "舊標題");
    assert.equal(undoSnap.days[0].slots[1].title, "別人的新破冰");
  });

  it("handles held document deletion and failed writes", () => {
    const base = makeSchedule([makeDay("d1", [makeSlot("s1", 540, 30, { title: "A" })])], {
      updatedAt: 1000,
    });
    const sent = makeSchedule([makeDay("d1", [makeSlot("s1", 540, 30, { title: "A1" })])], {
      updatedAt: 1500,
    });
    const merged = makeSchedule(sent.days, { updatedAt: 2000 });

    // 成功後若寫入期間暫存了「文件已刪除」
    const settledDelOk = settleWrite({ base, sent, merged, held: null, empty });
    assert.deepEqual(settledDelOk.rebases, [
      [sent, merged],
      [merged, empty],
    ]);
    assert.equal(settledDelOk.nextBase, null);

    // 失敗時處理暫存的新快照、忽略舊快照、處理文件刪除
    const newerRemote = makeSchedule(
      [makeDay("d1", [makeSlot("s1", 540, 30, { title: "B" })])],
      { updatedAt: 2100 },
    );
    const staleRemote = makeSchedule(
      [makeDay("d1", [makeSlot("s1", 540, 30, { title: "Old" })])],
      { updatedAt: 500 },
    );

    const failWithNewer = settleWrite({ base, sent, merged: null, held: newerRemote, empty });
    assert.deepEqual(failWithNewer.rebases, [[base, newerRemote]]);
    assert.equal(failWithNewer.nextBase, newerRemote);

    const failWithStale = settleWrite({ base, sent, merged: null, held: staleRemote, empty });
    assert.deepEqual(failWithStale.rebases, []);
    assert.equal(failWithStale.nextBase, base);

    const failWithDeleted = settleWrite({ base, sent, merged: null, held: null, empty });
    assert.deepEqual(failWithDeleted.rebases, [[base, empty]]);
    assert.equal(failWithDeleted.nextBase, null);

    const failWithNone = settleWrite({ base, sent, merged: null, held: undefined, empty });
    assert.deepEqual(failWithNone.rebases, []);
    assert.equal(failWithNone.nextBase, base);
  });
});

describe("mergeSlotEdit", () => {
  it("merges sheet edits with concurrent edits to other fields, rotation, and subItems without mutating inputs", () => {
    const opened = makeSlot("s1", 540, 60, {
      title: "闖關",
      assignee: "小明",
      location: "操場",
      remarks: "舊備註",
      rotation: { isRotation: true, roundMinutes: 10, whistleRule: "一短哨", linkedTableId: null },
      subItems: [makeSub("sub1", { title: "Walk", remarks: "集合" })],
    });
    const edited: ScheduleSlot = {
      ...opened,
      title: "科學闖關",
      rotation: { ...opened.rotation!, roundMinutes: 15 },
      subItems: [
        { ...opened.subItems![0], title: "Walk（前段）" },
        makeSub("sub-sheet", { title: "發道具" }),
      ],
    };
    const current: ScheduleSlot = {
      ...opened,
      startMinutes: 555,
      location: "大禮堂",
      remarks: "雨備室內",
      rotation: { ...opened.rotation!, linkedTableId: "tbl-1", whistleRule: "兩短哨" },
      subItems: [
        { ...opened.subItems![0], remarks: "集合點名" },
        makeSub("sub-remote", { title: "帶隊洗手" }),
      ],
    };

    const snapOpened = JSON.stringify(opened);
    const snapEdited = JSON.stringify(edited);
    const snapCurrent = JSON.stringify(current);

    const merged = mergeSlotEdit(opened, edited, current);
    assert.equal(merged.startMinutes, 555);
    assert.equal(merged.durationMinutes, 60);
    assert.equal(merged.title, "科學闖關");
    assert.equal(merged.assignee, "小明");
    assert.equal(merged.location, "大禮堂");
    assert.equal(merged.remarks, "雨備室內");
    assert.deepEqual(merged.rotation, {
      isRotation: true,
      roundMinutes: 15,
      whistleRule: "兩短哨",
      linkedTableId: "tbl-1",
    });
    assert.equal(merged.subItems?.length, 3);
    assert.equal(merged.subItems?.[0].title, "Walk（前段）");
    assert.equal(merged.subItems?.[0].remarks, "集合點名");
    assert.deepEqual(
      merged.subItems?.map((s) => s.id).sort(),
      ["sub-remote", "sub-sheet", "sub1"],
    );

    // 未修改面板直接合併時保留最新 current（含原本 subItems 為 undefined 但對方新增的情況）
    const openedNoSubs = makeSlot("s2", 600, 30, { title: "點心" });
    const currentWithSub: ScheduleSlot = {
      ...openedNoSubs,
      location: "川堂",
      subItems: [makeSub("sub-new", { title: "洗手" })],
    };
    const unchangedMerged = mergeSlotEdit(openedNoSubs, { ...openedNoSubs }, currentWithSub);
    assert.deepEqual(unchangedMerged, currentWithSub);

    assert.equal(JSON.stringify(opened), snapOpened);
    assert.equal(JSON.stringify(edited), snapEdited);
    assert.equal(JSON.stringify(current), snapCurrent);
  });
});

describe("crew schedule export", () => {
  const scheduleWithSecrets: CampSchedule = {
    campId: "camp-crew",
    ownerId: "owner-1",
    campNotes: "SECRET_CAMP_NOTES_ONLY_ADMIN",
    updatedAt: 1700000000000,
    days: [
      {
        id: "d1",
        phase: "camp",
        campDayKey: "Day 1",
        label: "第一天",
        date: "2026-07-10",
        venue: "SECRET_VENUE_HALL",
        slots: [
          makeSlot("s2", 600, 60, {
            title: "大地闖關",
            assignee: "SECRET_ASSIGNEE_B",
            location: "SECRET_LOCATION_B",
            remarks: "SECRET_REMARKS_B",
            color: "activity",
            subItems: [
              makeSub("sub1", {
                title: "SECRET_SUBITEM_WALK",
                assignee: "SECRET_SUB_ASSIGNEE",
                location: "SECRET_SUB_LOCATION",
                remarks: "SECRET_SUB_REMARKS",
              }),
            ],
          }),
          makeSlot("s1", 540, 30, {
            title: "早操報到",
            assignee: "SECRET_ASSIGNEE_A",
            location: "SECRET_LOCATION_A",
            remarks: "SECRET_REMARKS_A",
            color: "teaching",
          }),
        ],
      },
    ],
  };

  const hiddenTokens = [
    "SECRET_ASSIGNEE_A",
    "SECRET_ASSIGNEE_B",
    "SECRET_LOCATION_A",
    "SECRET_LOCATION_B",
    "SECRET_REMARKS_A",
    "SECRET_REMARKS_B",
    "SECRET_SUBITEM_WALK",
    "SECRET_SUB_ASSIGNEE",
    "SECRET_SUB_LOCATION",
    "SECRET_SUB_REMARKS",
    "SECRET_VENUE_HALL",
    "SECRET_CAMP_NOTES_ONLY_ADMIN",
    "負責人",
    "地點",
    "備註",
  ];

  it("exports crew xlsx without hidden fields, empty columns, or notes sheet, sorted by start time", async () => {
    const blob = exportScheduleXlsx(scheduleWithSecrets, "測試營隊", { crew: true });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const wb = XLSX.read(bytes, { type: "array" });

    assert.deepEqual(wb.SheetNames, ["第一天"]);
    const ws = wb.Sheets["第一天"];
    const rows = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 });

    // Banner 只有階段、名稱與日期，沒有 venue
    assert.equal(rows[0][0], "[營期] 第一天 · 2026-07-10");
    assert.deepEqual(rows[1], ["時間", "內容"]);
    // 依 startMinutes 排序（09:00 在 10:00 前），且沒有子項目列
    assert.equal(rows.length, 4);
    assert.deepEqual(rows[2], ["09:00-09:30(30)", "早操報到"]);
    assert.deepEqual(rows[3], ["10:00-11:00(60)", "大地闖關"]);
    assert.deepEqual(ws["!merges"], [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }]);

    const allText = rows.flat().join("\n");
    for (const token of hiddenTokens) {
      assert.ok(!allText.includes(token), `crew xlsx must not contain ${token}`);
    }
  });

  it("exports crew docx without hidden fields and keeps admin xlsx full", async () => {
    const crewDocx = await exportScheduleDocx(scheduleWithSecrets, "測試營隊", { crew: true });
    const zip = await JSZip.loadAsync(await crewDocx.arrayBuffer());
    const xml = await zip.file("word/document.xml")!.async("string");

    assert.ok(xml.includes("[營期] 第一天 · 2026-07-10"));
    assert.ok(xml.includes("早操報到"));
    assert.ok(xml.includes("大地闖關"));
    assert.ok(xml.indexOf("早操報到") < xml.indexOf("大地闖關"));
    for (const token of hiddenTokens) {
      assert.ok(!xml.includes(token), `crew docx must not contain ${token}`);
    }

    // 管理員預設匯出仍完整保留所有欄位與營期備忘工作表
    const adminXlsx = exportScheduleXlsx(scheduleWithSecrets, "測試營隊");
    const adminWb = XLSX.read(new Uint8Array(await adminXlsx.arrayBuffer()), { type: "array" });
    assert.deepEqual(adminWb.SheetNames, ["第一天", "營期備忘"]);
    const adminText = adminWb.SheetNames.flatMap((name) =>
      XLSX.utils.sheet_to_json<string[]>(adminWb.Sheets[name], { header: 1 }).flat(),
    ).join("\n");
    assert.ok(adminText.includes("SECRET_ASSIGNEE_A"));
    assert.ok(adminText.includes("SECRET_LOCATION_B"));
    assert.ok(adminText.includes("SECRET_REMARKS_B"));
    assert.ok(adminText.includes("SECRET_SUBITEM_WALK"));
    assert.ok(adminText.includes("SECRET_VENUE_HALL"));
    assert.ok(adminText.includes("SECRET_CAMP_NOTES_ONLY_ADMIN"));
  });
});
