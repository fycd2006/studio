"use client";

import { useSyncExternalStore } from "react";

export type NativePushConnectionStatus = "idle" | "subscribing" | "ready" | "error";

export interface NativePushState {
  status: NativePushConnectionStatus;
  token: string | null;
  error: string | null;
}

const DEFAULT_STATE: NativePushState = {
  status: "idle",
  token: null,
  error: null,
};

let currentState: NativePushState = DEFAULT_STATE;
const listeners = new Set<() => void>();
const retryListeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

export function setNativePushStatus(next: NativePushState): void {
  if (
    currentState.status === next.status &&
    currentState.token === next.token &&
    currentState.error === next.error
  ) {
    return;
  }
  currentState = next;
  emit();
}

export function getNativePushStatus(): NativePushState {
  return currentState;
}

export function requestNativePushRetry(): void {
  retryListeners.forEach((fn) => fn());
}

export function subscribeNativePushRetry(listener: () => void): () => void {
  retryListeners.add(listener);
  return () => {
    retryListeners.delete(listener);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useNativePushStatus(): NativePushState {
  return useSyncExternalStore(subscribe, getNativePushStatus, () => DEFAULT_STATE);
}
