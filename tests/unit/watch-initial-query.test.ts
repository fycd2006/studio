import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { watchInitialQuery } from "@/firebase/firestore/watch-initial-query";

function setup(t: TestContext, recover = true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const listeners: Array<{ next: (rows: number[]) => void; fail: (e: {code: string}) => void }> = [];
  const removed: number[] = [];
  const events: Array<number[] | string> = [];
  const stop = watchInitialQuery<number[], {code: string}>((next, fail) => {
    const id = listeners.push({next, fail});
    return () => { removed.push(id); };
  }, rows => events.push(rows), e => events.push(e.code), recover);
  return { listeners, removed, events, stop };
}

test("首批資料無回應時只重接一次，舊查詢不能覆蓋後來的結果", t => {
  const { listeners, removed, events, stop } = setup(t);
  t.mock.timers.tick(3999);
  assert.equal(listeners.length, 1);
  t.mock.timers.tick(1);
  assert.deepEqual(removed, [1]);
  t.mock.timers.tick(60000);
  assert.equal(listeners.length, 2);
  listeners[1].next([2]);
  listeners[0].next([1]);
  listeners[0].fail({ code: "unavailable" });
  listeners[1].next([3]);
  stop();
  listeners[1].next([4]);
  assert.deepEqual(events, [[2], [3]]);
  assert.deepEqual(removed, [1, 2]);
});

test("空清單是有效結果，正常訂閱與其他查詢不增加讀取", t => {
  const ok = setup(t);
  ok.listeners[0].next([]);
  t.mock.timers.tick(60000);
  assert.equal(ok.listeners.length, 1);
  assert.deepEqual(ok.events, [[]]);
  ok.stop();
});

test("暫時性錯誤只重試一次，仍失敗時交回原本處理器", t => {
  const {listeners, stop, events} = setup(t);
  listeners[0].fail({code: "unavailable"});
  t.mock.timers.tick(500);
  assert.equal(listeners.length, 2);
  listeners[1].fail({code: "unavailable"});
  t.mock.timers.tick(5000);
  assert.deepEqual(events, ["unavailable"]);
  stop();
});

test("權限錯誤立即交由原本的處理器", t => {
  const {listeners, events, stop} = setup(t);
  listeners[0].fail({code: "permission-denied"});
  t.mock.timers.tick(5000);
  assert.equal(listeners.length, 1);
  assert.deepEqual(events, ["permission-denied"]);
  stop();
});

test("切換營隊取消首批等待中的重接", t => {
  const {listeners, events, stop} = setup(t);
  listeners[0].fail({code: "aborted"});
  stop();
  t.mock.timers.tick(5000);
  listeners[0].next([1]);
  assert.deepEqual(events, []);
  assert.equal(listeners.length, 1);
});

test("非啟動查詢維持原本的訂閱行為", t => {
  const {listeners, events, stop} = setup(t, false);
  t.mock.timers.tick(60000);
  listeners[0].fail({code: "unavailable"});
  assert.deepEqual(events, ["unavailable"]);
  assert.equal(listeners.length, 1);
  stop();
});

test("首次失敗不先送空陣列，重試可成功回傳空集合", t => {
  const { listeners, events, stop } = setup(t);

  listeners[0].fail({ code: "deadline-exceeded" });

  t.mock.timers.tick(499);
  assert.deepEqual(events, []);
  assert.equal(listeners.length, 1);

  t.mock.timers.tick(1);
  listeners[1].next([]);
  listeners[0].fail({ code: "permission-denied" });

  t.mock.timers.tick(60000);

  assert.deepEqual(events, [[]]);
  assert.equal(listeners.length, 2);
  stop();
});

test("首次空集合後失敗，直接交付錯誤", t => {
  const { listeners, events, stop } = setup(t);

  listeners[0].next([]);
  listeners[0].fail({ code: "unavailable" });

  t.mock.timers.tick(60000);

  assert.deepEqual(events, [[], "unavailable"]);
  assert.equal(listeners.length, 1);
  stop();
});

test("重試失敗只交付最後錯誤，忽略第一個監聽器的遲到空集合", t => {
  const { listeners, events, stop } = setup(t);

  listeners[0].fail({ code: "aborted" });
  t.mock.timers.tick(500);

  listeners[1].fail({ code: "permission-denied" });
  listeners[0].next([]);

  t.mock.timers.tick(60000);

  assert.deepEqual(events, ["permission-denied"]);
  assert.equal(listeners.length, 2);
  stop();
});
