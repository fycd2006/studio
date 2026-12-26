import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatScheduleSyncError,
  shouldAcceptRemoteSchedule,
  shouldApplyDeferredRemoteAfterFlush,
  shouldClearDirtyOnWriteComplete,
} from "../../src/lib/schedule-sync";

describe("schedule-sync helpers", () => {
  it("only clears dirty flag when completed write matches latest local revision", () => {
    assert.equal(shouldClearDirtyOnWriteComplete(1, 2), false);
    assert.equal(shouldClearDirtyOnWriteComplete(2, 2), true);
  });

  it("blocks remote snapshots while local edits are dirty", () => {
    assert.equal(
      shouldAcceptRemoteSchedule({
        hasDirtyLocal: true,
        remoteUpdatedAt: 2000,
        lastWrittenAt: 1000,
      }),
      false,
    );
    assert.equal(
      shouldAcceptRemoteSchedule({
        hasDirtyLocal: false,
        remoteUpdatedAt: 2000,
        lastWrittenAt: 1000,
      }),
      true,
    );
  });

  it("applies deferred remote snapshot only when newer than flushed write", () => {
    assert.equal(
      shouldApplyDeferredRemoteAfterFlush({ remoteUpdatedAt: null, flushedUpdatedAt: 1000 }),
      false,
    );
    assert.equal(
      shouldApplyDeferredRemoteAfterFlush({ remoteUpdatedAt: 1000, flushedUpdatedAt: 1000 }),
      false,
    );
    assert.equal(
      shouldApplyDeferredRemoteAfterFlush({ remoteUpdatedAt: 1500, flushedUpdatedAt: 1000 }),
      true,
    );
  });

  it("formats permission-denied and generic sync errors clearly", () => {
    const permZh = formatScheduleSyncError({ code: "permission-denied" }, false);
    assert.match(permZh, /campSchedules/);
    assert.match(permZh, /權限/);

    const permEn = formatScheduleSyncError(
      { name: "FirestorePermissionError", message: "Missing or insufficient permissions." },
      true,
    );
    assert.match(permEn, /campSchedules/);
    assert.match(permEn, /Permission denied/i);

    const genericZh = formatScheduleSyncError(new Error("boom"), false);
    assert.match(genericZh, /同步至雲端失敗/);
  });
});
