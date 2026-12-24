import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { accessibleCamps, isCampAccessible, pickFallbackCamp } from "../../src/lib/camp-access";
import type { Camp } from "../../src/types/plan";

const camp = (id: string, isLocked: boolean) => ({ id, name: id, isLocked }) as Camp;
const locked = camp("locked", true);
const open = camp("open", false);

describe("專案鎖定：誰進得去哪個專案", () => {
  it("隊輔看不到也進不去鎖定的專案", () => {
    assert.equal(isCampAccessible(locked, "crew"), false);
    assert.deepEqual(accessibleCamps([locked, open], "crew"), [open]);
  });

  it("還沒登入的人，權限不會比隊輔大", () => {
    assert.equal(isCampAccessible(locked, null), false);
    assert.deepEqual(accessibleCamps([locked, open], null), [open]);
  });

  it("管理員不受鎖定限制", () => {
    assert.equal(isCampAccessible(locked, "admin"), true);
    assert.deepEqual(accessibleCamps([locked, open], "admin"), [locked, open]);
  });

  it("首選專案被鎖定時，隊輔退到第一個可用的專案", () => {
    assert.equal(pickFallbackCamp([locked, open], "crew", "locked"), open);
    assert.equal(pickFallbackCamp([locked, open], "admin", "locked"), locked);
  });

  it("全部鎖定時回 null，不把隊輔送回進不去的專案（issue #9）", () => {
    assert.equal(pickFallbackCamp([locked], "crew", "locked"), null);
    assert.equal(pickFallbackCamp([], "crew"), null);
  });
});
