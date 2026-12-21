import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatSize(bytes: number | string | bigint): string {
  const numBytes = typeof bytes === 'bigint'
    ? Number(bytes)
    : typeof bytes === 'string'
      ? Number(bytes)
      : bytes;
  if (!numBytes || numBytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
  const i = Math.min(Math.floor(Math.log(numBytes) / Math.log(k)), sizes.length - 1);
  return parseFloat((numBytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

export function formatBitrate(bps: number | string | bigint | null | undefined): string {
  if (bps == null) return '-';
  const n = typeof bps === 'bigint' ? Number(bps) : typeof bps === 'string' ? Number(bps) : bps;
  if (!n || isNaN(n)) return '-';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} Mb/s`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} Kb/s`;
  return `${Math.round(n)} b/s`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || isNaN(seconds)) return '-';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
