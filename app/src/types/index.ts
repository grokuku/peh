// Types pour la vidéothèque et la compression

export interface CompressionProfile {
  id: string;
  name: string;
  description: string;
  // Critères
  minDuration?: number; // en secondes
  maxDuration?: number; // en secondes
  minResolution?: number; // en pixels (hauteur)
  maxResolution?: number; // en pixels (hauteur)
  minSize?: number; // en MB
  maxSize?: number; // en MB
  // Paramètres de compression
  targetResolution?: number; // hauteur cible (ex: 1080, 720)
  targetBitrate?: number; // en kbps
  targetCodec: 'h264' | 'h265' | 'vp9' | 'av1';
  crf?: number; // Constant Rate Factor (qualité)
  preset?: 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium' | 'slow' | 'slower' | 'veryslow';
  audioBitrate?: number; // en kbps
  createdAt: Date;
  updatedAt: Date;
}

export interface Library {
  id: string;
  name: string;
  path: string;
  description?: string;
  profileIds: string[]; // Profils assignés à cette library
  autoScan: boolean;
  scanInterval?: number; // en minutes
  lastScan?: Date;
  videoCount: number;
  totalSize: number; // en bytes (modifié)
  createdAt: Date;
  updatedAt: Date;
}

export type VideoStatus = 'pending' | 'compressed' | 'bypassed' | 'compressing' | 'error';

export interface Video {
  id: string;
  libraryId: string;
  filename: string;
  path: string;
  size: number; // en bytes
  duration: number; // en secondes
  width: number;
  height: number;
  bitrate: number; // en bps
  codec: string;
  fps: number;
  // Statut
  status: VideoStatus;
  needsCompression: boolean;
  matchedProfileId?: string;
  bypassReason?: string;
  // Historique
  originalSize: number;
  compressedSize?: number;
  compressionDate?: Date;
  compressionLog?: string;
  createdAt: Date;
  updatedAt: Date;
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

export interface AppState {
  profiles: CompressionProfile[];
  libraries: Library[];
  videos: Video[];
  jobs: CompressionJob[];
}