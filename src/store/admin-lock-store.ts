import { create } from "zustand";

interface AdminLockControl {
  visible: boolean;
  isLocked: boolean;
  onToggle: (() => void) | null;
}

interface AdminLockStore extends AdminLockControl {
  setLockControl: (control: AdminLockControl) => void;
  reset: () => void;
}

export const useAdminLockStore = create<AdminLockStore>((set) => ({
  visible: false,
  isLocked: true,
  onToggle: null,
  setLockControl: (control) => set(control),
  reset: () => set({ visible: false, isLocked: true, onToggle: null }),
}));
