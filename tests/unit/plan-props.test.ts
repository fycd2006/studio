import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyPropOps,
  diffProps,
  PROP_COMMIT_TTL_MS,
  shouldKeepPropBatch,
  type PropPatchOp,
} from "@/lib/plan-props";

const a = {
  id: "a",
  name: "球",
  quantity: "1",
  unit: "顆",
};

const b = {
  ...a,
  id: "b",
};

test("兩端從空集合新增，重試不重複或重設已編輯的列", () => {
  const add = diffProps([], [a]);
  const both = applyPropOps(
    applyPropOps([], add),
    diffProps([], [b]),
  );

  assert.deepEqual(both, [a, b]);

  const edited = applyPropOps(
    both,
    diffProps([a], [{ ...a, name: "球拍" }]),
  );

  assert.equal(applyPropOps(edited, add), edited);
});

test("同列不同欄與不同列可合併，重送相同變更不寫入", () => {
  const local = diffProps([a], [{ ...a, quantity: "2" }]);

  const remote = [
    { ...a, isFromClub: true },
    { ...b, remarks: "備用" },
  ];

  const merged = applyPropOps(remote, local);

  assert.deepEqual(merged, [
    { ...remote[0], quantity: "2" },
    remote[1],
  ]);

  assert.equal(applyPropOps(merged, local), merged);
  assert.equal(remote[0].quantity, "1");
});

test("刪除後舊更新不復活，復原保留其他列的最新值", () => {
  const remove = diffProps([a, b], [b]);
  const latest = { ...b, name: "新名稱" };

  const left = applyPropOps([a, latest], remove);

  assert.deepEqual(left, [latest]);

  assert.equal(
    applyPropOps(left, [
      ...remove,
      ...diffProps([a], [{ ...a, name: "舊" }]),
    ]),
    left,
  );

  assert.deepEqual(
    applyPropOps(left, diffProps([b], [a, b])),
    [a, latest],
  );
});

test("依序套用新增、編輯、清空和取消勾選", () => {
  const ops: PropPatchOp[] = [
    { type: "add", item: a },
    {
      type: "update",
      propId: "a",
      changes: {
        remarks: "X",
        isToPurchase: true,
      },
    },
    {
      type: "update",
      propId: "a",
      changes: {
        remarks: "",
        isToPurchase: false,
      },
    },
  ];

  const result = applyPropOps([], ops);

  assert.deepEqual(result, [
    {
      ...a,
      remarks: "",
      isToPurchase: false,
    },
  ]);

  assert.deepEqual(applyPropOps(result, ops), result);
});

test("尚未完成的交易不因快照缺失或超時被回收", () => {
  assert.equal(shouldKeepPropBatch({}, undefined, false, 100_000), true);
  assert.equal(shouldKeepPropBatch({}, undefined, true, 100_000), true);
});

test("快照先到，交易完成後能立即回收", () => {
  const batch = { committedUpdatedAt: 500, committedAtMs: 100 };
  assert.equal(shouldKeepPropBatch(batch, 500, true, 101), false);
  assert.equal(shouldKeepPropBatch(batch, 501, true, 101), false);
  assert.equal(shouldKeepPropBatch(batch, 499, true, 101), true);
});

test("已提交教案從目前集合消失時回收", () => {
  const batch = { committedUpdatedAt: 500, committedAtMs: 100 };
  assert.equal(shouldKeepPropBatch(batch, undefined, true, 101), false);
  assert.equal(shouldKeepPropBatch(batch, undefined, false, 101), true);
});

test("時間戳倒退時已提交批次仍有保護上限", () => {
  const batch = { committedUpdatedAt: 999_999, committedAtMs: 100 };
  assert.equal(
    shouldKeepPropBatch(batch, 1, true, 100 + PROP_COMMIT_TTL_MS - 1),
    true,
  );
  assert.equal(
    shouldKeepPropBatch(batch, 1, true, 100 + PROP_COMMIT_TTL_MS),
    false,
  );
});

test("無集合訂閱時已提交批次最後仍會回收", () => {
  const batch = { committedUpdatedAt: 500, committedAtMs: 100 };
  assert.equal(
    shouldKeepPropBatch(batch, undefined, false, 100 + PROP_COMMIT_TTL_MS),
    false,
  );
});

test("快速新增、勾選、取消勾選與刪除不留下道具", () => {
  const ops: PropPatchOp[] = [
    { type: "add", item: a },
    { type: "update", propId: a.id, changes: { isToPurchase: true } },
    { type: "update", propId: a.id, changes: { isToPurchase: false } },
    { type: "remove", propId: a.id },
  ];
  assert.deepEqual(applyPropOps([], ops), []);
});

test("移除失敗批次後保留其他已排隊操作", () => {
  const failed: PropPatchOp[] = [
    { type: "update", propId: a.id, changes: { quantity: "9" } },
  ];
  const later: PropPatchOp[] = [
    { type: "update", propId: a.id, changes: { isFromClub: true } },
  ];
  const base = [a, b];
  const optimistic = applyPropOps(base, [...failed, ...later]);
  const rolledBack = applyPropOps(base, later);
  assert.equal(optimistic[0].quantity, "9");
  assert.equal(rolledBack[0].quantity, "1");
  assert.equal(rolledBack[0].isFromClub, true);
  assert.equal(rolledBack[1], b);
});
