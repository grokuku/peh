// Types for the video library and compression system

export interface CompressionProfile {
  id: string;
  name: string;
  description?: string;
  type: string;

  // Matching criteria
  minDuration?: number; // in seconds
  maxDuration?: number; // in seconds
  minResolution?: number; // in pixels (height)
  maxResolution?: number; // in pixels (height)
  minSize?: number; // in MB
  maxSize?: number; // in MB

  // Encoder settings (Pouille Encoder CLI flags)
  encoder?: string;
  container?: string;
  videoCQ?: number;
  videoMaxRate?: number;
  noCrop: boolean;

  defaultLanguage?: string;
  unknownLanguage?: string;
  originalLanguage?: string;
  audioFilter?: string;
  textFilter?: string;
  cleanForceFlag: boolean;
  noStreamsRename: boolean;

  // Filtering
  brBracket?: string;
  tagFilter?: string;
  maxGrowthRatio?: number;
  noFilterRemux: boolean;
  noGrowthRemux: boolean;

  // Processing
  threads?: number;
  noBackup: boolean;
  backupDir?: string;
  tmpDir?: string;
  forceEncode: boolean;

  createdAt: string;
  updatedAt: string;
}

export interface Library {
  id: string;
  name: string;
  path: string;
  description?: string;
  profileIds: string[]; // Profiles assigned to this library
  autoScan: boolean;
  watchFs?: boolean;
  scanInterval?: number; // in minutes
  lastScan?: Date;
  videoCount: number;
  totalSize: number | string; // in bytes (BigInt from API as string)
  compressedSize?: number | string;
  spaceSaved?: number | string;
  createdAt: Date;
  updatedAt: Date;
}

// Video status must match backend Prisma schema values exactly
export type VideoStatus = 'UNTESTED' | 'SIZE_OK' | 'NO_PROFILE' | 'SHOULD_COMPRESS' | 'COMPRESSING' | 'BYPASSED' | 'FORCE_COMPRESS' | 'ERROR';

export interface Video {
  id: string;
  libraryId: string;
  filename: string;
  absolutePath: string;
  
  // Sizes (BigInt fields arrive as strings from the API)
  originalSizeBytes: string;
  compressedSizeBytes: string | null;
  lastModified: string;
  
  // Technical metadata (ffprobe)
  duration: number | null;
  width: number | null;
  height: number | null;
  bitrate: string | null;
  videoCodec: string | null;
  audioCodecs: string | null;
  videoTags?: string | null;
  
  // Series/NFO metadata
  seriesTitle: string | null;
  season: number | null;
  episode: number | null;
  
  // Status
  status: VideoStatus;
  matchedProfileId: string | null;
  matchReason?: string | null;
  lastEncodeOutput: string | null;
  encodeError: string | null;
  bypassReason: string | null;
  
  createdAt: string;
  updatedAt: string;
}

export interface CompressionJob {
  id: string;
  videoId: string;
  profileId: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number; // 0-100
  startedAt?: Date;
  completedAt?: Date;
  errorMessage?: string;
}

export interface GlobalStats {
  total: number;
  UNTESTED: number;
  SIZE_OK: number;
  NO_PROFILE: number;
  SHOULD_COMPRESS: number;
  COMPRESSING: number;
  BYPASSED: number;
  FORCE_COMPRESS: number;
  ERROR: number;
  totalOriginalSize: number;
  totalCompressedSize: number;
  totalSpaceSaved: number;
}

export interface LibraryStats {
  total: number;
  UNTESTED: number;
  SIZE_OK: number;
  NO_PROFILE: number;
  SHOULD_COMPRESS: number;
  COMPRESSING: number;
  BYPASSED: number;
  FORCE_COMPRESS: number;
  ERROR: number;
}

export interface ScheduleWindow {
  enabled: boolean;
  startTime: string; // HH:MM format
  endTime: string;   // HH:MM format
}

export interface GlobalSettings {
  id: string;
  maxConcurrentJobs: number;
  maxJobsPerHour: number;
  encodeSort?: string;
  paused?: boolean;
  scheduleWindow: ScheduleWindow;
}

export interface AppState {
  profiles: CompressionProfile[];
  libraries: Library[];
  videos: Video[];
  jobs: CompressionJob[];
}