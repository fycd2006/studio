/** 營隊流程階段 */
export type SchedulePhase = "training" | "stationing" | "camp" | "other";

/** 流程時段重點標記色票類別 */
export type ScheduleHighlightColor =
  | "none"
  | "teaching"
  | "activity"
  | "course"
  | "ceremony";

/** 時段內的子項目（例如平行分工或細項流程） */
export interface ScheduleSubItem {
  id: string;
  title: string;
  assignee: string;
  location: string;
  remarks: string;
}

/** 闖關時段與輪替表的關聯設定 */
export interface ScheduleRotationMeta {
  isRotation: boolean;
  linkedTableId?: string | null;
  roundMinutes?: number | null;
  whistleRule?: string;
}

/** 單一流程時段 */
export interface ScheduleSlot {
  id: string;
  startMinutes: number;
  durationMinutes: number | null;
  isPinned?: boolean;
  isFlexible?: boolean;
  title: string;
  assignee: string;
  location: string;
  remarks: string;
  color: ScheduleHighlightColor;
  subItems?: ScheduleSubItem[];
  rotation?: ScheduleRotationMeta;
}

/** 單日流程表 */
export interface ScheduleDay {
  id: string;
  phase: SchedulePhase;
  label: string;
  campDayKey?: string;
  date?: string;
  venue?: string;
  slots: ScheduleSlot[];
}

/** 營隊完整流程表文件（campSchedules/{campId}） */
export interface CampSchedule {
  campId: string;
  ownerId: string;
  campNotes: string;
  days: ScheduleDay[];
  updatedAt: number;
  updatedBy?: string;
}
