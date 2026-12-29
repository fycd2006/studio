import assert from "node:assert/strict";
import { it } from "node:test";
import {
  countDoubleBookedPairs,
  groupConflictsBySlot,
} from "../../src/components/schedule/schedule-ui-helpers";

it("按時段分組，保留順序、重複項目與原物件", () => {
  const a = { slotId: "a", kind: "gap" };
  const b = { slotId: "b", kind: "overlap" };
  const c = { slotId: "a", kind: "overlap" };
  const groups = groupConflictsBySlot([a, b, c, a]);
  assert.deepEqual([...groups], [["a", [a, c, a]], ["b", [b]]]);
  assert.equal(groups.get("a")?.[1], c);
  assert.equal(groupConflictsBySlot([]).size, 0);
});

it("同一人雙向衝突只算一次，不同人或不同時段組合分開算", () => {
  const ab = { slotId: "a", otherSlotId: "b", otherTitle: "", assignee: "Amy" };
  const ba = { ...ab, slotId: "b", otherSlotId: "a", assignee: "AMY" };
  assert.equal(countDoubleBookedPairs([]), 0);
  assert.equal(countDoubleBookedPairs([ab, ba, ab]), 1);
  assert.equal(countDoubleBookedPairs([
    ab, ba, { ...ab, assignee: "Bob" }, { ...ab, otherSlotId: "c" },
  ]), 3);
});
