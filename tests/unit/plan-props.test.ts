import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyPropOps,
  diffProps,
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
