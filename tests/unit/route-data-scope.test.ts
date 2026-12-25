import { test } from "node:test";
import assert from "node:assert/strict";
import { getRouteDataScope } from "@/lib/route-data-scope";

test("單一教案頁不需要全營隊教案清單也不需要輪站表", () => {
  assert.deepEqual(getRouteDataScope("/plans/abc123"), {
    isPlanDetail: true,
    needsAllPlans: false,
    needsTables: false,
  });
});

test("總覽、首頁與歷史頁需要教案清單，不需要輪站表", () => {
  for (const path of ["/", "/plans", "/history"]) {
    assert.deepEqual(getRouteDataScope(path), {
      isPlanDetail: false,
      needsAllPlans: true,
      needsTables: false,
    });
  }
});

test("行政中樞與設定頁需要教案清單與輪站表", () => {
  for (const path of ["/admin", "/admin/rotation", "/settings"]) {
    assert.deepEqual(getRouteDataScope(path), {
      isPlanDetail: false,
      needsAllPlans: true,
      needsTables: true,
    });
  }
});

test("登入頁與問題回報頁不訂閱教案與輪站表", () => {
  for (const path of ["/login", "/feedback"]) {
    assert.deepEqual(getRouteDataScope(path), {
      isPlanDetail: false,
      needsAllPlans: false,
      needsTables: false,
    });
  }
});
