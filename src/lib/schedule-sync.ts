/** Pure helpers for schedule sync and load error formatting. */

function getErrorFields(err: unknown): { code: string; message: string; name: string } {
  const record =
    err && typeof err === "object"
      ? (err as { code?: unknown; message?: unknown; name?: unknown })
      : null;
  return {
    code: typeof record?.code === "string" ? record.code : "",
    message: typeof record?.message === "string" ? record.message : "",
    name: typeof record?.name === "string" ? record.name : "",
  };
}

function isPermissionDeniedError(err: unknown): boolean {
  const { code, message, name } = getErrorFields(err);
  return (
    code === "permission-denied" ||
    (name === "FirebaseError" && message.includes("Missing or insufficient permissions")) ||
    message.includes("Missing or insufficient permissions") ||
    message.includes("permission-denied") ||
    name === "FirestorePermissionError"
  );
}

function isOfflineError(err: unknown): boolean {
  const { code } = getErrorFields(err);
  return (
    code === "unavailable" ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  );
}

export function formatScheduleSyncError(
  err: unknown,
  isEn: boolean,
  kept?: boolean,
): string {
  let base: string;
  if (isPermissionDeniedError(err)) {
    base = isEn
      ? "This account can't edit the schedule right now. Check that you're signed in as an admin."
      : "這個帳號目前不能修改流程表，請確認是用管理員帳號登入。";
  } else if (isOfflineError(err)) {
    base = isEn
      ? "No connection. Not saved to the cloud yet."
      : "網路連不上，還沒存到雲端。";
  } else {
    base = isEn
      ? "Not saved to the cloud. Please try again."
      : "沒有存到雲端，請再試一次。";
  }

  if (kept === true) {
    return (
      base +
      (isEn
        ? " Your edits are still here; press Retry to save them."
        : "剛才的修改還在，恢復後按「重試」就會存好。")
    );
  }
  if (kept === false) {
    return (
      base +
      (isEn ? " Your last action was not applied." : "剛才的動作沒有生效。")
    );
  }
  return base;
}

export function formatScheduleLoadError(err: unknown, isEn: boolean): string {
  if (isPermissionDeniedError(err)) {
    return isEn
      ? "This account can't view the schedule right now. Please sign in again or ask an admin."
      : "這個帳號目前看不到流程表，請重新登入或請管理員確認。";
  }
  return isEn
    ? "Couldn't load the schedule. Check your connection and refresh."
    : "流程表載入失敗，請確認網路後重新整理。";
}
