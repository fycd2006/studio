/** Pure helpers for schedule real-time sync state transitions and error formatting. */

export function shouldClearDirtyOnWriteComplete(
  completedRevision: number,
  latestRevision: number,
): boolean {
  return completedRevision === latestRevision;
}

export function shouldAcceptRemoteSchedule(params: {
  hasDirtyLocal: boolean;
  remoteUpdatedAt: number;
  lastWrittenAt: number;
}): boolean {
  return !params.hasDirtyLocal;
}

export function shouldApplyDeferredRemoteAfterFlush(params: {
  remoteUpdatedAt: number | null;
  flushedUpdatedAt: number;
}): boolean {
  return (
    params.remoteUpdatedAt !== null &&
    params.remoteUpdatedAt > params.flushedUpdatedAt
  );
}

export function formatScheduleSyncError(err: unknown, isEn: boolean): string {
  const record =
    err && typeof err === "object" ? (err as { code?: unknown; message?: unknown; name?: unknown }) : null;
  const code = typeof record?.code === "string" ? record.code : "";
  const message = typeof record?.message === "string" ? record.message : "";
  const name = typeof record?.name === "string" ? record.name : "";

  const isPermissionDenied =
    code === "permission-denied" ||
    name === "FirebaseError" && message.includes("Missing or insufficient permissions") ||
    message.includes("Missing or insufficient permissions") ||
    message.includes("permission-denied") ||
    (name === "FirestorePermissionError");

  if (isPermissionDenied) {
    return isEn
      ? "Permission denied when syncing schedule. Ensure Firestore rules for campSchedules are deployed and you are signed in as an admin."
      : "流程表同步權限不足：請確認已部署 campSchedules 的 Firestore 安全規則，並確認目前為管理員帳號。";
  }

  const isOffline =
    code === "unavailable" ||
    (typeof navigator !== "undefined" && navigator.onLine === false);

  if (isOffline) {
    return isEn
      ? "Network offline or Firestore unavailable. Your changes are still pending locally—retry when connected."
      : "網路連線異常，目前無法寫入雲端；您的修改暫保留於本機，請於連線恢復後重試同步。";
  }

  return isEn
    ? "Failed to sync schedule with the cloud. Please retry."
    : "流程表同步至雲端失敗，請稍後再試一次。";
}
