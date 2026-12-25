import { create } from 'zustand';
import type { FieldPresence } from '@/hooks/use-presence';

interface PresenceState {
  planId: string | null;
  activeViewers: FieldPresence[];
  setPresence: (planId: string | null, activeViewers: FieldPresence[]) => void;
  clearPresence: (planId: string) => void;
}

export const usePresenceStore = create<PresenceState>((set) => ({
  planId: null,
  activeViewers: [],
  setPresence: (planId, activeViewers) => set({ planId, activeViewers }),
  clearPresence: (planId) =>
    set((state) => (state.planId === planId ? { planId: null, activeViewers: [] } : state)),
}));
