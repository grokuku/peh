import { prisma } from '../config/prisma';

export type ErrorContext = 'SCAN' | 'ENCODE' | 'RESTORE' | 'MATCH' | 'INTEGRITY';

export interface VideoErrorInput {
    videoId?: string | null;
    filename?: string | null;
    absolutePath?: string | null;
    libraryId?: string | null;
    libraryName?: string | null;
    profileId?: string | null;
    profileName?: string | null;
    context: ErrorContext;
    message: string;
    details?: string | null;
    resolvedAt?: Date | null;
}

/** Append an entry to the error history (never throws). */
export async function recordVideoError(input: VideoErrorInput): Promise<void> {
    try {
        await prisma.videoError.create({
            data: {
                videoId: input.videoId ?? null,
                filename: input.filename ?? null,
                absolutePath: input.absolutePath ?? null,
                libraryId: input.libraryId ?? null,
                libraryName: input.libraryName ?? null,
                profileId: input.profileId ?? null,
                profileName: input.profileName ?? null,
                context: input.context,
                message: input.message.slice(0, 5000),
                details: input.details ? input.details.slice(0, 30000) : null,
                resolvedAt: input.resolvedAt ?? null,
            },
        });
    } catch (err) {
        console.error('[History] Failed to record video error:', err);
    }
}

export interface CompressionRecordInput {
    videoId?: string | null;
    filename: string;
    absolutePath: string;
    libraryId?: string | null;
    libraryName?: string | null;
    profileId?: string | null;
    profileName?: string | null;
    startedAt: Date;
    finishedAt: Date;
    durationMs: number;
    originalSizeBytes: bigint;
    compressedSizeBytes: bigint;
    originalBitrate?: bigint | null;
    compressedBitrate?: bigint | null;
    originalVideoCodec?: string | null;
    compressedVideoCodec?: string | null;
    originalWidth?: number | null;
    originalHeight?: number | null;
    compressedWidth?: number | null;
    compressedHeight?: number | null;
    originalDuration?: number | null;
    compressedDuration?: number | null;
    gainBytes: bigint;
    gainPercent: number;
    output?: string | null;
}

/** Append an entry to the compression history (never throws). */
export async function recordCompression(input: CompressionRecordInput): Promise<void> {
    try {
        await prisma.compressionRecord.create({
            data: {
                videoId: input.videoId ?? null,
                filename: input.filename,
                absolutePath: input.absolutePath,
                libraryId: input.libraryId ?? null,
                libraryName: input.libraryName ?? null,
                profileId: input.profileId ?? null,
                profileName: input.profileName ?? null,
                startedAt: input.startedAt,
                finishedAt: input.finishedAt,
                durationMs: input.durationMs,
                originalSizeBytes: input.originalSizeBytes,
                compressedSizeBytes: input.compressedSizeBytes,
                originalBitrate: input.originalBitrate ?? null,
                compressedBitrate: input.compressedBitrate ?? null,
                originalVideoCodec: input.originalVideoCodec ?? null,
                compressedVideoCodec: input.compressedVideoCodec ?? null,
                originalWidth: input.originalWidth ?? null,
                originalHeight: input.originalHeight ?? null,
                compressedWidth: input.compressedWidth ?? null,
                compressedHeight: input.compressedHeight ?? null,
                originalDuration: input.originalDuration ?? null,
                compressedDuration: input.compressedDuration ?? null,
                gainBytes: input.gainBytes,
                gainPercent: input.gainPercent,
                output: input.output ? input.output.slice(0, 10000) : null,
            },
        });
    } catch (err) {
        console.error('[History] Failed to record compression:', err);
    }
}
