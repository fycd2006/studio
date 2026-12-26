import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScheduleSlot } from "../../src/types/schedule";
import {
  alignToPrevious,
  applySlotEdit,
  durationUntil,
  insertByTime,
  insertNewSlot,
  insertSlotAt,
  keepAcrossMidnight,
  parseClipboardTable,
  parseTimeInput,
  pasteIntoSlots,
  reorderSlots,
} from "../../src/lib/schedule-edit";
import { detectDayConflicts, formatMinutes } from "../../src/lib/schedule-time";

const slot = (
  id: string,
  startMinutes: number,
  durationMinutes: number | null,
  extra: Partial<ScheduleSlot> = {},
): ScheduleSlot => ({
  id,
  startMinutes,
  durationMinutes,
  title: id,
  assignee: "",
  location: "",
  remarks: "",
  color: "none",
  ...extra,
});
/** 11:30–13:00 是刻意留的午休 */
const day = () => [
  slot("報到", 540, 30),
  slot("始業式", 570, 60),
  slot("破冰", 630, 60),
  slot("闖關", 780, 90),
  slot("點心", 870, 30),
];
const show = (slots: ScheduleSlot[]) =>
  slots.map((s) => `${formatMinutes(s.startMinutes)} ${s.id}`);

describe("編輯時段", () => {
  it("沒有改到時間就不動任何時段", () => {
    const slots = day();
    assert.deepEqual(applySlotEdit(slots, { ...slots[1], title: "開幕" }).map((s) => s.startMinutes), [540, 570, 630, 780, 870]);
  });

  it("延長時後面平移同樣分鐘，午休長度不變", () => {
    const slots = day();
    assert.deepEqual(show(applySlotEdit(slots, { ...slots[0], durationMinutes: 40 })), [
      "09:00 報到", "09:40 始業式", "10:40 破冰", "13:10 闖關", "14:40 點心",
    ]);
  });

  it("推到固定時段就停", () => {
    const slots = day();
    slots[3].isPinned = true;
    const next = applySlotEdit(slots, { ...slots[0], durationMinutes: 40 });
    assert.deepEqual(show(next).slice(2), ["10:40 破冰", "13:00 闖關", "14:30 點心"]);
  });

  it("平行時段不會被推，也不會把後面推兩次", () => {
    const slots = [slot("A", 540, 60), slot("B", 540, 60), slot("C", 600, 30)];
    assert.deepEqual(show(applySlotEdit(slots, { ...slots[0], durationMinutes: 70 })), [
      "09:00 A", "09:00 B", "10:10 C",
    ]);
    assert.deepEqual(show(applySlotEdit(slots, { ...slots[0], durationMinutes: 30 })), [
      "09:00 A", "09:00 B", "10:00 C",
    ]);
  });

  it("沒有結束時間的時段不推後面", () => {
    const slots = [slot("就寢", 1290, null), slot("晨操", 1350, 30)];
    assert.deepEqual(show(applySlotEdit(slots, { ...slots[0], startMinutes: 1300 })), [
      "21:40 就寢", "22:30 晨操",
    ]);
  });
});

describe("插入、排序與搬移", () => {
  it("有空檔就用空檔，不推後面；沒有空檔才順延", () => {
    const inGap = insertSlotAt(day(), 3, slot("午餐", 0, 30), { fitGap: true });
    assert.deepEqual(show(inGap).slice(3), ["11:30 午餐", "13:00 闖關", "14:30 點心"]);
    const noGap = insertSlotAt(day(), 1, slot("合照", 0, 10));
    assert.deepEqual(show(noGap), [
      "09:00 報到", "09:30 合照", "09:40 始業式", "10:40 破冰", "13:10 闖關", "14:40 點心",
    ]);
  });

  it("空檔比預設時長短時，新時段縮到剛好", () => {
    const next = insertSlotAt([slot("A", 540, 30), slot("B", 580, 30)], 1, slot("新", 0, 30), { fitGap: true });
    assert.equal(next[1].durationMinutes, 10);
    assert.equal(next[2].startMinutes, 580);
  });

  it("拖到最前面時，當天仍從原本時間開始，段落外不變", () => {
    assert.deepEqual(show(reorderSlots(day(), 2, 0)), [
      "09:00 破冰", "10:00 報到", "10:30 始業式", "13:00 闖關", "14:30 點心",
    ]);
  });

  it("任意換順序都不會多出或少掉時段，總結束時間不變", () => {
    for (let from = 0; from < 5; from++) {
      for (let to = 0; to < 5; to++) {
        const next = reorderSlots(day(), from, to);
        assert.equal(new Set(next.map((s) => s.id)).size, 5);
        assert.equal(next[4].startMinutes + next[4].durationMinutes!, 900);
        assert.equal(next[0].startMinutes, 540);
      }
    }
  });

  it("搬到別天照原本時間插入", () => {
    assert.deepEqual(show(insertByTime(day(), slot("加場", 700, 20))).slice(2, 5), [
      "10:30 破冰", "11:40 加場", "13:00 闖關",
    ]);
  });

  it("可以往前接上空檔，也可以解開重疊", () => {
    assert.deepEqual(show(alignToPrevious(day(), 3)).slice(3), ["11:30 闖關", "13:00 點心"]);
    const overlap = [slot("A", 540, 60), slot("B", 580, 30), slot("C", 610, 30)];
    assert.deepEqual(show(alignToPrevious(overlap, 1)), ["09:00 A", "10:00 B", "10:30 C"]);
  });

  it("平行時段不算衝突", () => {
    assert.deepEqual(detectDayConflicts([slot("A", 540, 60), slot("B", 540, 60)]), []);
  });
});

describe("時間輸入", () => {
  it("接受常見寫法", () => {
    for (const raw of ["930", "0930", "9:30", "9.30", "９：３０", "9點30", " 09:30 "]) {
      assert.equal(parseTimeInput(raw)?.startMinutes, 570, raw);
    }
    assert.equal(parseTimeInput("9")?.startMinutes, 540);
    assert.deepEqual(parseTimeInput("930-1045"), { startMinutes: 570, durationMinutes: 75 });
    assert.deepEqual(parseTimeInput("09:30–10:45(75)"), { startMinutes: 570, durationMinutes: 75 });
  });

  it("看不懂的一律拒絕，不亂猜", () => {
    for (const raw of ["", "上午", "25:00", "9:75", "990", "9-10-11", "9:3"]) {
      assert.equal(parseTimeInput(raw), null, raw);
    }
  });

  it("處理跨午夜", () => {
    assert.equal(durationUntil(1380, 30), 90);
    assert.equal(keepAcrossMidnight(30, 1450), 1470);
    assert.equal(keepAcrossMidnight(30, 540), 30);
  });
});

describe("從 Excel／Word 貼上", () => {
  const create = (startMinutes: number) => slot(`new-${startMinutes}`, startMinutes, 30, { title: "" });

  it("依匯出的欄位順序對應，不夠的列自動新增", () => {
    const table = parseClipboardTable("16:00-17:00\t晚餐\t生活組\t餐廳\t素食另外放\r\n17:00\t營火\t活動長\t操場\t\r\n");
    const { slots, rowCount } = pasteIntoSlots(day(), 4, "title", table, create);
    assert.equal(rowCount, 2);
    assert.equal(slots.length, 6);
    assert.deepEqual(
      [slots[4].title, slots[4].startMinutes, slots[4].durationMinutes, slots[4].assignee, slots[4].location, slots[4].remarks],
      ["晚餐", 960, 60, "生活組", "餐廳", "素食另外放"],
    );
    assert.equal(slots[5].title, "營火");
  });

  it("有表頭就照表頭，也認得獨立的時長欄", () => {
    const withHeader = parseClipboardTable("時間\t地點\t項目\n9:00\t操場\t晨操");
    const a = pasteIntoSlots([], 0, "title", withHeader, create).slots[0];
    assert.deepEqual([a.location, a.title], ["操場", "晨操"]);
    const b = pasteIntoSlots([], 0, "title", [["9:00", "45", "晨操"]], create).slots[0];
    assert.deepEqual([b.durationMinutes, b.title], [45, "晨操"]);
  });

  it("沒有時間欄時從游標那一欄開始，且不動既有時間", () => {
    const { slots } = pasteIntoSlots(day(), 0, "assignee", [["小安", "校門口"], ["小美", "禮堂"]], create);
    assert.deepEqual([slots[0].assignee, slots[1].location], ["小安", "禮堂"]);
    assert.deepEqual(slots.map((s) => s.startMinutes), day().map((s) => s.startMinutes));
  });

  it("保留儲存格內的換行與引號", () => {
    assert.deepEqual(parseClipboardTable('闖關\t"每關十分鐘\n雨天改""室內"""'), [
      ["闖關", '每關十分鐘\n雨天改"室內"'],
    ]);
  });

  it("未加引號但以雙引號開頭的儲存格不會吞併多列或吃掉引號（#13）", () => {
    assert.deepEqual(
      parseClipboardTable('09:00\t"開場\t小安\n09:30\t破冰\t小美\n10:00\t"結業\t小華'),
      [
        ["09:00", '"開場', "小安"],
        ["09:30", "破冰", "小美"],
        ["10:00", '"結業', "小華"],
      ],
    );
    assert.deepEqual(parseClipboardTable('09:00\t"破冰"小遊戲\t小安'), [
      ["09:00", '"破冰"小遊戲', "小安"],
    ]);
  });

  it("貼上開放結束（21:30-）與跨午夜列時正確解析（#17）", () => {
    const open = pasteIntoSlots([], 0, "title", [["21:30-", "就寢"]], create);
    assert.equal(open.slots[0].startMinutes, 1290);
    assert.equal(open.slots[0].durationMinutes, null);
    assert.equal(open.slots[0].title, "就寢");

    const overnight = pasteIntoSlots(
      [],
      0,
      "title",
      [
        ["23:30-00:30", "檢討會"],
        ["00:30-01:00", "就寢"],
      ],
      create,
    );
    assert.equal(overnight.slots[0].startMinutes, 1410);
    assert.equal(overnight.slots[0].durationMinutes, 60);
    assert.equal(overnight.slots[1].startMinutes, 1470);
    assert.equal(overnight.slots[1].durationMinutes, 30);
    assert.deepEqual(detectDayConflicts(overnight.slots), []);
  });

  it("欄位自動偵測認得 9.30、9點30 與全形數字／時長（#18）", () => {
    const a = pasteIntoSlots([], 0, "title", [["9.30", "報到", "小安"]], create).slots[0];
    assert.deepEqual([a.startMinutes, a.title, a.assignee], [570, "報到", "小安"]);

    const b = pasteIntoSlots([], 0, "title", [["9點30", "報到"]], create).slots[0];
    assert.deepEqual([b.startMinutes, b.title], [570, "報到"]);

    const c = pasteIntoSlots([], 0, "title", [["０９３０", "報到"]], create).slots[0];
    assert.deepEqual([c.startMinutes, c.title], [570, "報到"]);

    const d = pasteIntoSlots([], 0, "title", [["09:00", "３０分", "報到"]], create).slots[0];
    assert.deepEqual([d.startMinutes, d.durationMinutes, d.title], [540, 30, "報到"]);
  });
});

describe("平行群組、固定錨點與面板新建回歸測試", () => {
  it("面板儲存新建時段保留使用者輸入時間，只推重疊、不往前拉（#3）", () => {
    const base = [
      slot("s1", 540, 30),
      slot("s2", 570, 60),
      slot("s3", 630, 60),
      slot("s4", 780, 90),
    ];

    const noOverlap = insertNewSlot(base, slot("new", 720, 60));
    assert.deepEqual(
      noOverlap.map((s) => [s.id, s.startMinutes, s.durationMinutes]),
      [
        ["s1", 540, 30],
        ["s2", 570, 60],
        ["s3", 630, 60],
        ["new", 720, 60],
        ["s4", 780, 90],
      ],
    );

    const earlier = insertNewSlot(base, slot("new", 670, 20));
    assert.deepEqual(
      earlier.map((s) => [s.id, s.startMinutes, s.durationMinutes]),
      [
        ["s1", 540, 30],
        ["s2", 570, 60],
        ["s3", 630, 60],
        ["new", 670, 20],
        ["s4", 780, 90],
      ],
    );

    const overlapping = insertNewSlot(base, slot("new", 750, 60));
    assert.equal(overlapping.find((s) => s.id === "new")?.startMinutes, 750);
    assert.equal(overlapping.find((s) => s.id === "s4")?.startMinutes, 810);
  });

  it("applySlotEdit 納入前後與固定的平行成員計算群組結束時間（#5）", () => {
    // (a) 縮短後方平行成員不把 C 拉前與 A 重疊
    const a = [slot("A", 540, 60), slot("B", 540, 60), slot("C", 600, 30)];
    assert.deepEqual(show(applySlotEdit(a, { ...a[1], durationMinutes: 30 })), [
      "09:00 A",
      "09:00 B",
      "10:00 C",
    ]);

    // (b) 延長較短平行成員但未超過群組最晚結束時不推 C
    const b = [slot("A", 540, 90), slot("B", 540, 60), slot("C", 630, 30)];
    assert.deepEqual(show(applySlotEdit(b, { ...b[1], durationMinutes: 75 })), [
      "09:00 A",
      "09:00 B",
      "10:30 C",
    ]);

    // (c) 固定平行成員屬於同一群組，不應中止對 C 的順延
    const c = [slot("A", 540, 60), slot("B", 540, 60, { isPinned: true }), slot("C", 600, 30)];
    assert.deepEqual(show(applySlotEdit(c, { ...c[0], durationMinutes: 90 })), [
      "09:00 A",
      "09:00 B",
      "10:30 C",
    ]);

    // 後續固定時段或群組內有未知結束時間仍中止順延
    const laterPin = [slot("A", 540, 60), slot("B", 540, 60), slot("C", 600, 30, { isPinned: true })];
    assert.equal(applySlotEdit(laterPin, { ...laterPin[0], durationMinutes: 90 })[2].startMinutes, 600);
    const unknownEnd = [slot("A", 540, 60), slot("B", 540, null), slot("C", 600, 30)];
    assert.equal(applySlotEdit(unknownEnd, { ...unknownEnd[0], durationMinutes: 90 })[2].startMinutes, 600);
  });

  it("reorderSlots 禁止拖曳固定時段，跨固定或平行區段改採插入規則（#6）", () => {
    // (a) 拖曳固定列回傳原陣列不變
    const pinnedDrag = [slot("A", 540, 30), slot("B", 570, 30, { isPinned: true }), slot("C", 600, 30)];
    assert.deepEqual(reorderSlots(pinnedDrag, 1, 0), pinnedDrag);

    // (b) 跨固定列拖曳：0 -> 2 與 2 -> 0
    const crossPin = [
      slot("A", 540, 30),
      slot("B", 570, 60, { isPinned: true }),
      slot("C", 630, 60),
      slot("D", 690, 30),
    ];
    const down = reorderSlots(crossPin, 0, 2);
    assert.deepEqual(show(down), ["09:30 B", "10:30 C", "11:30 A", "12:00 D"]);
    assert.equal(down.find((s) => s.id === "B")?.startMinutes, 570);

    const up = reorderSlots(crossPin, 2, 0);
    assert.deepEqual(show(up), ["08:00 C", "09:00 A", "09:30 B", "11:30 D"]);
    assert.equal(up.find((s) => s.id === "B")?.startMinutes, 570);

    // (c) 跨平行列拖曳：1 -> 3 不會把 C 往回推到 08:30
    const crossParallel = [
      slot("Z", 510, 30),
      slot("A", 540, 60),
      slot("B", 540, 30),
      slot("C", 600, 30),
    ];
    const moved = reorderSlots(crossParallel, 1, 3);
    assert.deepEqual(show(moved), ["08:30 Z", "09:00 B", "10:00 C", "10:30 A"]);
  });

  it("detectDayConflicts 與 alignToPrevious 以前一組平行時段最晚結束為準（#7）", () => {
    // (a) 不等長平行時段後緊接 C 不誤報空檔，往前接上也不會拉到 570
    const unequal = [slot("A", 540, 60), slot("B", 540, 30), slot("C", 600, 30)];
    assert.deepEqual(detectDayConflicts(unequal), []);
    assert.equal(alignToPrevious(unequal, 2)[2].startMinutes, 600);

    const withGap = [slot("A", 540, 60), slot("B", 540, 30), slot("C", 630, 30)];
    const gapConflicts = detectDayConflicts(withGap);
    assert.equal(gapConflicts.length, 1);
    assert.equal(gapConflicts[0].kind, "gap");
    assert.equal(gapConflicts[0].minutes, 30);
    assert.equal(alignToPrevious(withGap, 2)[2].startMinutes, 600);

    // (b) 同一起點：一固定一未固定報 pinned_collision；兩者皆固定或皆未固定皆不算衝突
    const mixedCurrPinned = detectDayConflicts([
      slot("A", 540, 45),
      slot("B", 540, 60, { isPinned: true }),
    ]);
    assert.equal(mixedCurrPinned.length, 1);
    assert.equal(mixedCurrPinned[0].slotId, "B");
    assert.equal(mixedCurrPinned[0].kind, "pinned_collision");
    assert.equal(mixedCurrPinned[0].minutes, 45);
    assert.match(mixedCurrPinned[0].message, /B/);

    const mixedPrevPinned = detectDayConflicts([
      slot("P", 540, 60, { isPinned: true }),
      slot("B", 540, 30),
    ]);
    assert.equal(mixedPrevPinned.length, 1);
    assert.equal(mixedPrevPinned[0].slotId, "B");
    assert.equal(mixedPrevPinned[0].kind, "pinned_collision");
    assert.equal(mixedPrevPinned[0].minutes, 30);
    assert.match(mixedPrevPinned[0].message, /P/);

    // 其中一個無時長取另一個；皆無時長或重疊為 0 則略過
    assert.equal(
      detectDayConflicts([slot("A", 540, null), slot("P", 540, 40, { isPinned: true })])[0]?.minutes,
      40,
    );
    assert.equal(
      detectDayConflicts([slot("A", 540, 25), slot("P", 540, null, { isPinned: true })])[0]?.minutes,
      25,
    );
    assert.deepEqual(
      detectDayConflicts([slot("A", 540, null), slot("P", 540, null, { isPinned: true })]),
      [],
    );
    assert.deepEqual(
      detectDayConflicts([slot("A", 540, 0), slot("P", 540, 60, { isPinned: true })]),
      [],
    );

    assert.deepEqual(
      detectDayConflicts([
        slot("A", 540, 60, { isPinned: true }),
        slot("B", 540, 60, { isPinned: true }),
      ]),
      [],
    );
    assert.deepEqual(detectDayConflicts([slot("A", 540, 60), slot("B", 540, 60)]), []);

    // 延長 A 使 B 落到固定時段 P 的起點時，應報 P 的 pinned_collision
    const abp = [slot("A", 540, 60), slot("B", 600, 30), slot("P", 630, 60, { isPinned: true })];
    const shifted = applySlotEdit(abp, { ...abp[0], durationMinutes: 90 });
    assert.deepEqual(show(shifted), ["09:00 A", "10:30 B", "10:30 P"]);
    const abpConflicts = detectDayConflicts(shifted);
    assert.equal(abpConflicts.length, 1);
    assert.equal(abpConflicts[0].slotId, "P");
    assert.equal(abpConflicts[0].kind, "pinned_collision");
    assert.equal(abpConflicts[0].minutes, 30);
    assert.match(abpConflicts[0].message, /P/);
  });

  it("只有結束時間格允許 24:00 / 2400 / 24（#19）", () => {
    for (const raw of ["24:00", "2400", "24"]) {
      assert.equal(parseTimeInput(raw), null, `start should reject ${raw}`);
      assert.deepEqual(parseTimeInput(raw, { allowEndOfDay: true }), {
        startMinutes: 1440,
        durationMinutes: null,
      });
    }
    assert.equal(durationUntil(1320, 1440), 120);
    assert.equal(parseTimeInput("24:30", { allowEndOfDay: true }), null);
  });

  it("insertSlotAt 在平行群組中間改插在群組之後；插在固定首列前緊貼其起點且不低於 0（#20）", () => {
    const parallel = [slot("A", 540, 60), slot("B", 540, 60), slot("C", 600, 30)];
    const afterGroup = insertSlotAt(parallel, 1, slot("NEW", 0, 30), { fitGap: true });
    assert.deepEqual(show(afterGroup), ["09:00 A", "09:00 B", "10:00 NEW", "10:30 C"]);

    const pinnedFirst = [slot("P", 540, 60, { isPinned: true }), slot("B", 600, 30)];
    const beforePinned = insertSlotAt(pinnedFirst, 0, slot("NEW", 0, 30));
    assert.deepEqual(show(beforePinned), ["08:30 NEW", "09:00 P", "10:00 B"]);

    const pinnedEarly = [slot("P", 15, 60, { isPinned: true })];
    const clampedZero = insertSlotAt(pinnedEarly, 0, slot("NEW", 0, 30));
    assert.equal(clampedZero[0].startMinutes, 0);
    assert.equal(clampedZero[1].startMinutes, 15);
  });

  it("窮舉含固定、平行、開放結束時段的所有重排與插入位置，皆滿足不變量", () => {
    const assertAlwaysTrue = (
      before: ScheduleSlot[],
      beforeSnapshot: string,
      after: ScheduleSlot[],
      expectedIds: string[],
      label: string,
    ) => {
      // 不修改原陣列
      assert.equal(JSON.stringify(before), beforeSnapshot, `${label}: mutated input`);
      // 不遺失、不重複
      assert.equal(after.length, expectedIds.length, `${label}: length mismatch`);
      assert.deepEqual(
        [...after.map((s) => s.id)].sort(),
        [...expectedIds].sort(),
        `${label}: id set mismatch`,
      );
      // 按 startMinutes 排序且皆 >= 0
      for (let i = 0; i < after.length; i++) {
        assert.ok(after[i].startMinutes >= 0, `${label}: negative startMinutes`);
        if (i > 0) {
          assert.ok(
            after[i - 1].startMinutes <= after[i].startMinutes,
            `${label}: unsorted at ${i} (${after[i - 1].startMinutes} > ${after[i].startMinutes})`,
          );
        }
      }
      // 固定時段時間不變
      for (const pinned of before.filter((s) => s.isPinned)) {
        const current = after.find((s) => s.id === pinned.id);
        assert.ok(current, `${label}: missing pinned ${pinned.id}`);
        assert.equal(current.startMinutes, pinned.startMinutes, `${label}: pinned start changed`);
        assert.equal(current.durationMinutes, pinned.durationMinutes, `${label}: pinned duration changed`);
      }
    };

    const fixtures = [
      [
        slot("A", 540, 30),
        slot("B1", 570, 60),
        slot("B2", 570, 30),
        slot("P", 630, 60, { isPinned: true }),
        slot("C", 690, 30),
        slot("O", 720, null),
      ],
      [
        slot("P0", 20, 30, { isPinned: true }),
        slot("B1", 50, 60),
        slot("B2", 50, 30),
        slot("O", 110, null),
        slot("C", 140, 30),
      ],
    ];

    for (const [fixtureIndex, base] of fixtures.entries()) {
      const snapshot = JSON.stringify(base);
      const baseIds = base.map((s) => s.id);

      // 窮舉所有 reorderSlots(from, to)
      for (let from = 0; from < base.length; from++) {
        for (let to = 0; to < base.length; to++) {
          const result = reorderSlots(base, from, to);
          assertAlwaysTrue(base, snapshot, result, baseIds, `f${fixtureIndex} reorder ${from}->${to}`);
        }
      }

      // 窮舉所有 insertSlotAt 位置（固定時長與開放結束、fitGap 兩種模式）
      for (let index = 0; index <= base.length; index++) {
        for (const fitGap of [false, true]) {
          for (const duration of [30, null]) {
            const added = slot("NEW", 540, duration);
            const result = insertSlotAt(base, index, added, { fitGap });
            assertAlwaysTrue(
              base,
              snapshot,
              result,
              [...baseIds, "NEW"],
              `f${fixtureIndex} insertSlotAt(${index}, fitGap=${fitGap}, dur=${duration})`,
            );
          }
        }
      }

      // 測試多個時間點的 insertNewSlot
      for (const start of [0, 10, 50, 540, 570, 600, 630, 680, 720, 800]) {
        for (const duration of [45, null]) {
          const added = slot("NEW", start, duration);
          const result = insertNewSlot(base, added);
          assertAlwaysTrue(
            base,
            snapshot,
            result,
            [...baseIds, "NEW"],
            `f${fixtureIndex} insertNewSlot(${start}, dur=${duration})`,
          );
        }
      }
    }
  });
});
