"use client";

import { createContext, useContext } from "react";
import type { Member } from "@/lib/member";

// Read-only consumers should not import the Firebase provider implementation.
export interface AccountState {
  member: Member | null;
  memberNicknames: ReadonlyMap<string, string>;
  memberRealNames: ReadonlyMap<string, string>;
  nicknameIndex: ReadonlyMap<string, readonly string[]> | undefined;
  accountHints: ReadonlyMap<string, string>;
  memberDirectoryReady: boolean;
  role: Member["role"] | null;
  isLoading: boolean;
  needsBinding: boolean;
  notice: string;
  logout: () => Promise<void>;
}
export const AuthContext = createContext<AccountState | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("AuthProvider is required");
  return value;
}
