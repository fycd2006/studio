export type TimerSoundSlot = 'reminder' | 'timeup';
export type AutoTuneMode = 'off' | 'natural' | 'robot';
export type AutoTuneScale = 'C-major' | 'chromatic';

export interface AudioProcessOptions {
  broadcastPolish: boolean;
  autoTune: AutoTuneMode;
  autoTuneScale: AutoTuneScale;
  /** 從原始音檔的第幾秒開始擷取（預設 0；供上傳完整歌曲時定位主歌起點）。 */
  startOffsetSeconds?: number;
}

export interface ProcessedAlarmAudio {
  wavBytes: Uint8Array;
  audioBase64: string;
  sampleRate: number;
  durationMs: number;
  byteLength: number;
  peaks: number[];
  trimmed: boolean;
  detectedMedianHz: number | null;
}

export interface CustomTimerSound {
  id: string;
  name: string;
  slot: TimerSoundSlot;
  mimeType: 'audio/wav';
  audioBase64: string;
  sampleRate: number;
  durationMs: number;
  byteLength: number;
  processing: AudioProcessOptions;
  createdAt: number;
  updatedAt: number;
}

export const MAX_CUSTOM_SOUND_SECONDS = 10;
export const MIN_CUSTOM_SOUND_MS = 250;
export const MAX_CUSTOM_SOUND_BASE64_CHARS = 330_000;
export const MAX_UPLOAD_FILE_BYTES = 15 * 1024 * 1024;
export const SOUND_NAME_MAX_LENGTH = 40;
export const MAX_TIMEUP_ROTATION_TRACKS = 8;

export const DEFAULT_AUDIO_PROCESS_OPTIONS: AudioProcessOptions = {
  broadcastPolish: true,
  autoTune: 'off',
  autoTuneScale: 'C-major',
  startOffsetSeconds: 0,
};

export const DEFAULT_TIMEUP_PROCESS_OPTIONS: AudioProcessOptions = {
  broadcastPolish: false,
  autoTune: 'off',
  autoTuneScale: 'C-major',
  startOffsetSeconds: 0,
};
