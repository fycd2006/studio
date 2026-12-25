import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyCollectionSnapshot,
  type DocChangeLike,
  type DocLike,
  type SnapshotLike,
  type WithId,
} from "@/firebase/firestore/collection-cache";
import { usePresenceStore } from "@/store/presence-store";

interface Item {
  order: number;
  content: string;
}

function makeDoc(item: WithId<Item>): DocLike<Item> {
  const { id, ...rest } = item;
  return { id, data: () => ({ ...rest }) };
}

function makeSnapshot(
  items: WithId<Item>[],
  changes: DocChangeLike<Item>[],
): SnapshotLike<Item> {
  return {
    docs: items.map(makeDoc),
    docChanges: () => changes,
  };
}

test("初始載入會填入所有文件並補上 id", () => {
  const cache = new Map<string, WithId<Item>>();
  const initial: WithId<Item>[] = [
    { id: "p1", order: 0, content: "a" },
    { id: "p2", order: 1, content: "b" },
  ];
  const rows = applyCollectionSnapshot(
    cache,
    null,
    makeSnapshot(
      initial,
      initial.map((item) => ({ type: "added", doc: makeDoc(item) })),
    ),
  );
  assert.deepEqual(rows, initial);
  assert.equal(cache.size, 2);
});

test("100 份文件只改 1 份時，只有該份重建物件，其餘 99 份維持相同參照", () => {
  const cache = new Map<string, WithId<Item>>();
  const initial: WithId<Item>[] = Array.from({ length: 100 }, (_, i) => ({
    id: `p${i}`,
    order: i,
    content: `content-${i}`,
  }));

  const first = applyCollectionSnapshot(
    cache,
    null,
    makeSnapshot(
      initial,
      initial.map((item) => ({ type: "added", doc: makeDoc(item) })),
    ),
  );

  const modified: WithId<Item> = { id: "p42", order: 42, content: "updated" };
  const nextItems = initial.map((item) => (item.id === "p42" ? modified : item));
  const second = applyCollectionSnapshot(
    cache,
    first,
    makeSnapshot(nextItems, [{ type: "modified", doc: makeDoc(modified) }]),
  );

  assert.notEqual(second, first);
  assert.equal(second.length, 100);
  let reused = 0;
  for (let i = 0; i < 100; i++) {
    if (i === 42) {
      assert.notEqual(second[i], first[i]);
      assert.deepEqual(second[i], modified);
    } else {
      assert.equal(second[i], first[i]);
      reused++;
    }
  }
  assert.equal(reused, 99);
});

test("新增、移除與重新排序會反映 snapshot.docs 的正確順序", () => {
  const cache = new Map<string, WithId<Item>>();
  const initial: WithId<Item>[] = [
    { id: "a", order: 0, content: "A" },
    { id: "b", order: 1, content: "B" },
    { id: "c", order: 2, content: "C" },
  ];
  const first = applyCollectionSnapshot(
    cache,
    null,
    makeSnapshot(
      initial,
      initial.map((item) => ({ type: "added", doc: makeDoc(item) })),
    ),
  );

  const d: WithId<Item> = { id: "d", order: 3, content: "D" };
  const reordered = [initial[2], d, initial[0]];
  const second = applyCollectionSnapshot(
    cache,
    first,
    makeSnapshot(reordered, [
      { type: "removed", doc: makeDoc(initial[1]) },
      { type: "added", doc: makeDoc(d) },
    ]),
  );

  assert.deepEqual(
    second.map((item) => item.id),
    ["c", "d", "a"],
  );
  assert.equal(second[0], first[2]);
  assert.equal(second[2], first[0]);
  assert.equal(cache.has("b"), false);
});

test("無變更且文件順序相同時回傳原本陣列參照", () => {
  const cache = new Map<string, WithId<Item>>();
  const initial: WithId<Item>[] = [
    { id: "x", order: 0, content: "X" },
    { id: "y", order: 1, content: "Y" },
  ];
  const first = applyCollectionSnapshot(
    cache,
    null,
    makeSnapshot(
      initial,
      initial.map((item) => ({ type: "added", doc: makeDoc(item) })),
    ),
  );
  const second = applyCollectionSnapshot(cache, first, makeSnapshot(initial, []));
  assert.equal(second, first);
});

test("SDK 的 docs getter 每批最多讀一次，原位更新只讀實際異動文件", () => {
  const cache = new Map<string, WithId<Item>>();
  const initial = ["a", "b", "c"].map((id, order) => ({ id, order, content: id }));
  let reads = 0;
  const first = applyCollectionSnapshot(cache, null, {
    get docs() { reads++; return initial.map(makeDoc); },
    docChanges: () => initial.map(item => ({ type: "added", doc: makeDoc(item) })),
  });
  assert.equal(reads, 1);
  const second = applyCollectionSnapshot(cache, first, {
    get docs(): never { throw new Error("不應重建所有文件"); },
    docChanges: () => [0, 2].map(index => ({
      type: "modified", oldIndex: index, newIndex: index,
      doc: makeDoc({ ...initial[index], content: "new" }),
    })),
  });
  assert.deepEqual(second.map(row => row.content), ["new", "b", "new"]);
  assert.deepEqual(first, initial);
  assert.equal(second[1], first[1]);
  assert.equal(cache.get("c"), second[2]);

  const moved = { ...second[2], order: -1 };
  const third = applyCollectionSnapshot(cache, second, {
    get docs() { reads++; return [moved, second[0], second[1]].map(makeDoc); },
    docChanges: () => [{ type: "modified", oldIndex: 2, newIndex: 0, doc: makeDoc(moved) }],
  });
  assert.equal(reads, 2);
  assert.deepEqual(third, [moved, second[0], second[1]]);
});

test("usePresenceStore 會保存 viewers 且舊教案清理不會蓋掉新教案", () => {
  const viewersA = [{ uid: "u1", name: "Alice", timestamp: 100 }];
  const viewersB = [{ uid: "u2", name: "Bob", timestamp: 200 }];

  usePresenceStore.getState().setPresence("plan-a", viewersA);
  assert.equal(usePresenceStore.getState().planId, "plan-a");
  assert.deepEqual(usePresenceStore.getState().activeViewers, viewersA);

  usePresenceStore.getState().setPresence("plan-b", viewersB);
  // Stale unmount cleanup for plan-a must not wipe plan-b.
  usePresenceStore.getState().clearPresence("plan-a");
  assert.equal(usePresenceStore.getState().planId, "plan-b");
  assert.deepEqual(usePresenceStore.getState().activeViewers, viewersB);

  usePresenceStore.getState().clearPresence("plan-b");
  assert.equal(usePresenceStore.getState().planId, null);
  assert.deepEqual(usePresenceStore.getState().activeViewers, []);
});
