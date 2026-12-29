import { create } from "zustand";
import {
  resolveAvailableMascotId,
  type MascotId,
} from "@/lib/mascot/mascot-registry";
import type {
  EmberExpression,
  EmberReaction,
} from "@/lib/mascot/ember-dialogue";
import { DEFAULT_MASCOT_ACCENT_HEX } from "@/lib/mascot/mascot-accent";

export const MASCOT_ENABLED_STORAGE_KEY = "camp:ember-enabled";
export const MASCOT_SELECTED_STORAGE_KEY = "camp:mascot-id";

export interface MascotReactionEvent {
  id: number;
  text: string;
  expression: EmberExpression;
  durationMs: number;
  celebrate?: boolean;
}

let reactionSeq = 0;

interface MascotState {
  enabled: boolean;
  selectedMascotId: MascotId;
  hydrated: boolean;
  baseAccentHex: string;
  accentHex: string;
  drawOpen: boolean;
  drawInitialGroup: string;
  drawOrigin: { x: number; y: number } | null;
  celebrateTick: number;
  reactionEvent: MascotReactionEvent | null;
  hydratePreferences: () => void;
  setEnabled: (enabled: boolean) => void;
  setSelectedMascotId: (id: MascotId) => void;
  setBaseAccentHex: (hex: string) => void;
  setAccentHex: (hex: string) => void;
  openDraw: (initialGroup?: string, origin?: { x: number; y: number } | null) => void;
  closeDraw: () => void;
  setDrawOpen: (open: boolean) => void;
  triggerCelebrate: () => void;
  emitReaction: (reaction: EmberReaction, opts?: { celebrate?: boolean }) => void;
}

function syncRootMascotAccent(hex: string) {
  if (typeof document !== "undefined") {
    document.documentElement.style.setProperty("--mascot-accent", hex);
  }
}

export const useMascotStore = create<MascotState>((set, get) => ({
  enabled: true,
  selectedMascotId: "ember",
  hydrated: false,
  baseAccentHex: DEFAULT_MASCOT_ACCENT_HEX,
  accentHex: DEFAULT_MASCOT_ACCENT_HEX,
  drawOpen: false,
  drawInitialGroup: "all",
  drawOrigin: null,
  celebrateTick: 0,
  reactionEvent: null,
  hydratePreferences: () => {
    if (get().hydrated || typeof window === "undefined") return;
    try {
      const savedEnabled = window.localStorage.getItem(MASCOT_ENABLED_STORAGE_KEY);
      const savedId = window.localStorage.getItem(MASCOT_SELECTED_STORAGE_KEY);
      set({
        enabled: savedEnabled === "false" ? false : true,
        selectedMascotId: resolveAvailableMascotId(savedId),
        hydrated: true,
      });
    } catch {
      set({ hydrated: true });
    }
  },
  setEnabled: (enabled) => {
    set({ enabled });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(MASCOT_ENABLED_STORAGE_KEY, String(enabled));
      } catch {
        // Ignore storage quota / privacy mode errors.
      }
    }
  },
  setSelectedMascotId: (id) => {
    const resolved = resolveAvailableMascotId(id);
    set({ selectedMascotId: resolved });
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(MASCOT_SELECTED_STORAGE_KEY, resolved);
      } catch {
        // Ignore storage quota / privacy mode errors.
      }
    }
  },
  setBaseAccentHex: (hex) => {
    const next = hex || DEFAULT_MASCOT_ACCENT_HEX;
    syncRootMascotAccent(next);
    if (get().baseAccentHex === next && get().accentHex === next) return;
    set({ baseAccentHex: next, accentHex: next });
  },
  setAccentHex: (hex) => {
    get().setBaseAccentHex(hex);
  },
  openDraw: (initialGroup, origin) => {
    set({
      drawOpen: true,
      drawInitialGroup: initialGroup || "all",
      drawOrigin: origin ?? null,
    });
  },
  closeDraw: () => set({ drawOpen: false }),
  setDrawOpen: (open) => set({ drawOpen: open }),
  triggerCelebrate: () => set((state) => ({ celebrateTick: state.celebrateTick + 1 })),
  emitReaction: (reaction, opts) =>
    set((state) => ({
      reactionEvent: {
        id: ++reactionSeq,
        text: reaction.text,
        expression: reaction.expression,
        durationMs: reaction.durationMs ?? 2200,
        celebrate: opts?.celebrate,
      },
      celebrateTick: opts?.celebrate ? state.celebrateTick + 1 : state.celebrateTick,
    })),
}));
