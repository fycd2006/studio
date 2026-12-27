import type { Delta } from "jsondiffpatch";

export type PlanCategory = 'activity' | 'teaching';

export interface Group {
  id: string;
  slug: string;
  nameZh: string;
  nameEn: string;
  createdAt?: number;
}

export const DEFAULT_GROUPS: Group[] = [
  { id: "group-activity", slug: "activity", nameZh: "活動組", nameEn: "Activity", createdAt: 0 },
  { id: "group-teaching", slug: "teaching", nameZh: "教學組", nameEn: "Teaching", createdAt: 0 },
];

export interface PropItem {
  id: string;
  name: string;
  quantity: string;
  unit: string;
  remarks?: string;
  isFromClub?: boolean;
  isToPurchase?: boolean;
}

export interface CampItem {
  id: string;
  usage: string;
  name: string;
  isPacked?: boolean;
  isChecked?: boolean;
}

export interface Camp {
  id: string;
  name: string;
  startDate?: string; // Legacy
  endDate?: string;   // Legacy
  campStartDate?: string;
  campEndDate?: string;
  meeting1StartDate?: string;
  meeting1EndDate?: string;
  meeting2StartDate?: string;
  meeting2EndDate?: string;
  meeting3StartDate?: string;
  meeting3EndDate?: string;
  trainingStartDate?: string;
  trainingEndDate?: string;
  siteStartDate?: string;
  siteEndDate?: string;
  isLocked?: boolean;
  ownerId: string;
  createdAt: number;
  campItems?: CampItem[];
  activeDay?: string;
  activeRoundIndex?: number;
}

export interface Station {
  id: string;
  name: string;
  location: string;
  lead: string;
  assistant: string;
  leadAssignees?: PlanAssignee[];
  assistantAssignees?: PlanAssignee[];
}

export interface RotationRound {
  cells: string[];
}

export interface TeamOrder {
  id: string;
  name: string;
  /** One station ID per round. Older tables may contain a station name and opponent. */
  stations: string[];
}

export interface RotationTableData {
  id: string;
  campId: string;
  ownerId: string;
  title: string;
  day: string;
  scheduleSlotId?: string;
  stations: Station[];
  rounds: RotationRound[]; 
  teamOrders: TeamOrder[];
}

export interface UserSettings {
  duration: number;
  timeLeft: number;
  targetEndTime?: number;
  isRunning: boolean;
  isReminderSet: boolean;
  isAlarmSet: boolean;
  /** 全體統一的時間到響鈴長度（秒，1–60；預設 5）。 */
  alarmDurationSeconds?: number;
  /** 本輪「時間到」輪播曲目索引（0..N-1，每開新一輪遞增循環）。 */
  timeupTrackIndex?: number;
  /** 區分「按了暫停（未滿 1 秒）」與「重設／新回合」，避免剛啟動立刻暫停再續跑誤跳下一首。 */
  timeupMidRoundPaused?: boolean;
  /** 全體同步的「時間到」輪播歌單 ID 清單（空陣列代表系統預設警報聲）。 */
  timeupSoundIds?: string[];
  /** 全體同步的「時間到」輪播歌單名稱清單（與 timeupSoundIds 一一對應）。 */
  timeupSoundNames?: string[];
  /** 最近一次更新「時間到」輪播歌單的時間戳（觸發各裝置更新快取）。 */
  timeupSoundUpdatedAt?: number;
  /** 全體同步的「剩 3 分鐘」自訂音效 ID（null/未設定代表使用系統預設 beep）。 */
  reminderSoundId?: string | null;
  /** 全體同步的「剩 3 分鐘」自訂音效顯示名稱。 */
  reminderSoundName?: string | null;
  /** 最近一次切換「剩 3 分鐘」音效的時間戳（觸發各裝置更新快取）。 */
  reminderSoundUpdatedAt?: number;
  updatedAt: number;
  activityTypes?: string[];
  groupTypes?: string[];
  groups?: Group[];
  defaultCampId?: string;
}

export interface PlanAssignee {
  name: string;
  uid: string | null;
}

export interface LessonPlan {
  id: string;
  campId: string;
  ownerId: string;
  category: PlanCategory;
  groupId?: string;
  scheduledName: string;
  activityName: string;
  members: string;
  leadMember?: string;
  assistantMember?: string;
  leadAssignees?: PlanAssignee[] | null;
  assistantAssignees?: PlanAssignee[] | null;
  time: string;
  location: string;
  purpose: string;
  process: string;
  content: string; 
  divisionOfLabor: string; 
  props: PropItem[]; 
  remarks: string; 
  openingClosingRemarks: string; 
  canvasData?: string | null; 
  canvasImage?: string | null;
  canvasHeight?: number | null; 
  googleDocUrl: string;
  order: number;
  updatedAt: number;
  isPropsPacked?: boolean;
  isPreDepartureChecked?: boolean;
}

export interface PlanVersion {
  id: string;
  planId: string;
  name: string;
  versionName?: string;
  isAuto?: boolean;
  createdAt: number;
  type: 'snapshot' | 'patch';
  authorId: string;
  authorName: string;
  authorColor: string;
  snapshot?: LessonPlan; // Present only if type is 'snapshot'
  delta?: string | Delta; // JSON text for new patches, inline delta for legacy patches
}

/** 
 * 選項折衷方案：內部選項維持純中文以減少視覺混亂
 * Values for the category dropdown, simplified to Chinese only as requested.
 */
export const SCHEDULE_OPTIONS = [
  '劇本',
  '起床遊戲',
  '大地遊戲',
  '科學闖關',
  '科學實驗',
  '科學手作',
];
