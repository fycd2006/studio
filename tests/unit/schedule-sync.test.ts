import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatScheduleLoadError,
  formatScheduleSyncError,
} from "../../src/lib/schedule-sync";

describe("schedule-sync helpers", () => {
  it("formats permission, offline, and generic sync errors without technical jargon", () => {
    const permErr = { code: "permission-denied" };
    const permFallbackErr = {
      name: "FirestorePermissionError",
      message: "Missing or insufficient permissions.",
    };
    const offlineErr = { code: "unavailable" };
    const genericErr = new Error("boom");

    assert.equal(
      formatScheduleSyncError(permErr, false),
      "這個帳號目前不能修改流程表，請確認是用管理員帳號登入。",
    );
    assert.equal(
      formatScheduleSyncError(permFallbackErr, true),
      "This account can't edit the schedule right now. Check that you're signed in as an admin.",
    );

    assert.equal(
      formatScheduleSyncError(offlineErr, false, true),
      "網路連不上，還沒存到雲端。剛才的修改還在，恢復後按「重試」就會存好。",
    );
    assert.equal(
      formatScheduleSyncError(offlineErr, true, true),
      "No connection. Not saved to the cloud yet. Your edits are still here; press Retry to save them.",
    );

    assert.equal(
      formatScheduleSyncError(genericErr, false, false),
      "沒有存到雲端，請再試一次。剛才的動作沒有生效。",
    );
    assert.equal(
      formatScheduleSyncError(genericErr, true, false),
      "Not saved to the cloud. Please try again. Your last action was not applied.",
    );

    assert.equal(
      formatScheduleSyncError(genericErr, false),
      "沒有存到雲端，請再試一次。",
    );

    const allOutputs: string[] = [];
    for (const err of [permErr, permFallbackErr, offlineErr, genericErr]) {
      for (const isEn of [false, true]) {
        for (const kept of [undefined, true, false] as const) {
          allOutputs.push(formatScheduleSyncError(err, isEn, kept));
        }
        allOutputs.push(formatScheduleLoadError(err, isEn));
      }
    }

    for (const text of allOutputs) {
      assert.doesNotMatch(text, /firestore/i, `unexpected technical word in: ${text}`);
      assert.doesNotMatch(text, /campSchedules/i, `unexpected technical word in: ${text}`);
    }
  });

  it("formats schedule load errors clearly for volunteers", () => {
    assert.equal(
      formatScheduleLoadError({ code: "permission-denied" }, false),
      "這個帳號目前看不到流程表，請重新登入或請管理員確認。",
    );
    assert.equal(
      formatScheduleLoadError({ code: "permission-denied" }, true),
      "This account can't view the schedule right now. Please sign in again or ask an admin.",
    );
    assert.equal(
      formatScheduleLoadError(new Error("network"), false),
      "流程表載入失敗，請確認網路後重新整理。",
    );
    assert.equal(
      formatScheduleLoadError(new Error("network"), true),
      "Couldn't load the schedule. Check your connection and refresh.",
    );
  });
});
