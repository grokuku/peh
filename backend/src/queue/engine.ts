import { Queue, Worker, Job } from 'bullmq';
import { prisma } from '../config/prisma';
import { executeEncodeJob } from '../services/docker';

// Redis connection config
const redisConnection = { host: process.env.REDIS_HOST || 'peh-redis', port: 6379 };

// Verify Redis connectivity at startup
export const encodeQueue = new Queue('encode', {
    connection: redisConnection,
    defaultJobOptions: {
        removeOnComplete: { count: 1000 },
        removeOnFail: { age: 86400, count: 5000 }, // Auto-remove failed jobs after 24h
        attempts: 1,
    },
});

// Singleton scan queue — shared between the API endpoint and the autoScan scheduler.
// Has cleanup options so completed/failed scan jobs don't accumulate in Redis.
export const scanQueue = new Queue('library-scan', {
    connection: redisConnection,
    defaultJobOptions: {
        removeOnComplete: { count: 200 },
        removeOnFail: { age: 86400, count: 1000 },
        attempts: 1,
    },
});

// Queue de réparation des fichiers (mkvmerge) — jobs longs, sérialisés.
export const repairQueue = new Queue('repair', {
    connection: redisConnection,
    defaultJobOptions: {
        removeOnComplete: { count: 100 },
        removeOnFail: { age: 86400, count: 200 },
        attempts: 1,
    },
});

verifyRedisConnection().catch(() => {});

async function verifyRedisConnection() {
    try {
        const client = await encodeQueue.client;
        await (client as any).ping();
        console.log(`[Engine] Redis connection verified at ${redisConnection.host}:${redisConnection.port}`);
    } catch (err: any) {
        console.error(`[Engine] Redis connection failed at ${redisConnection.host}:${redisConnection.port}:`, err.message);
        console.error('[Engine] Encoding and scanning features will not work without Redis.');
    }
}

// ==================== ENCODE WORKER ====================

let currentConcurrency = 1;
let currentMaxJobsPerHour = 0;

/**
 * Create (or recreate) the encode Worker with the given concurrency and rate limit.
 * BullMQ limiter is set at construction time, so runtime changes require recreating the worker.
 * The previous worker is closed gracefully (waits for active jobs to finish).
 */
function createEncodeWorker(concurrency: number, maxJobsPerHour: number): Worker {
    const limiter = maxJobsPerHour > 0
        ? { max: maxJobsPerHour, duration: 3_600_000 } // per hour
        : undefined;

    const worker = new Worker('encode', async (job: Job) => {
        const { videoId } = job.data;
        console.log(`[EncodeWorker] Processing encode job for video ${videoId}`);
        try {
            await executeEncodeJob(videoId);
        } catch (err) {
            console.error(`[EncodeWorker] Encode failed for video ${videoId}:`, err);
            throw err;
        }
    }, {
        connection: redisConnection,
        concurrency,
        ...(limiter ? { limiter } : {}),
    });

    worker.on('completed', (job) => {
        console.log(`[EncodeWorker] Job ${job.id} completed successfully`);
        applyPendingWorkerRecreation().catch(() => {});
    });
    worker.on('failed', (job, err) => {
        console.error(`[EncodeWorker] Job ${job?.id} failed:`, err.message);
        applyPendingWorkerRecreation().catch(() => {});
    });

    return worker;
}

let encodeWorker = createEncodeWorker(currentConcurrency, currentMaxJobsPerHour);
let pendingWorkerRecreation = false;
let pausedByUser = false;
let queuePausedBySchedule = false;

/**
 * Aligne l'état pause/reprise des files sur l'état global :
 *   - encodage en pause si pause manuelle OU hors fenêtre de planification ;
 *   - scan en pause si pause manuelle uniquement.
 */
async function syncQueuePauseState(): Promise<void> {
    const pauseEncode = pausedByUser || queuePausedBySchedule;
    try {
        if (pauseEncode) await encodeQueue.pause();
        else await encodeQueue.resume();
    } catch (err) {
        console.error('[Engine] Failed to sync encode queue pause state:', err);
    }
    try {
        if (pausedByUser) await scanQueue.pause();
        else await scanQueue.resume();
    } catch (err) {
        console.error('[Engine] Failed to sync scan queue pause state:', err);
    }
    try {
        if (pausedByUser) await repairQueue.pause();
        else await repairQueue.resume();
    } catch (err) {
        console.error('[Engine] Failed to sync repair queue pause state:', err);
    }
}

export function isGloballyPaused(): boolean {
    return pausedByUser;
}

/** Pause/reprend globalement les files de scan et d'encodage. */
export async function setGlobalPaused(paused: boolean): Promise<void> {
    pausedByUser = !!paused;
    await syncQueuePauseState();
    console.log(`[Engine] Global pause ${pausedByUser ? 'ENABLED (scan + encodage en pause)' : 'disabled'}`);
}

// Initialize concurrency + rate limit from persisted GlobalSettings at startup
(async () => {
    try {
        const settings = await prisma.globalSettings.findUnique({ where: { id: '__singleton__' } });
        if (settings) {
            currentConcurrency = settings.maxConcurrentJobs || 1;
            currentMaxJobsPerHour = settings.maxJobsPerHour || 0;
            pausedByUser = !!settings.paused;
            // Recreate the worker with persisted settings (limiter must be set at creation)
            await recreateEncodeWorker();
            await syncQueuePauseState();
            console.log(`[Engine] Initialized from settings: concurrency=${currentConcurrency}, maxJobsPerHour=${currentMaxJobsPerHour}, paused=${pausedByUser}`);
        }
    } catch (err) {
        console.error('[Engine] Could not load settings, using defaults:', err);
    }
})();

/**
 * Recreate the encode worker with the current concurrency and rate limit.
 * Used at startup and when the rate limit changes.
 */
async function recreateEncodeWorker() {
    const oldWorker = encodeWorker;
    encodeWorker = createEncodeWorker(currentConcurrency, currentMaxJobsPerHour);
    await oldWorker.close();
}

/**
 * Check if a pending worker recreation (due to a rate-limit change) can now be applied.
 * Called after jobs complete/fail and by setEncodeRateLimit.
 */
async function applyPendingWorkerRecreation() {
    if (!pendingWorkerRecreation) return;
    const activeCount = await encodeQueue.getActiveCount();
    if (activeCount === 0) {
        try {
            await recreateEncodeWorker();
            console.log(`[Engine] Worker recreated with rate limit ${currentMaxJobsPerHour}/hour`);
        } catch (err) {
            console.error('[Engine] Failed to recreate worker for new rate limit:', err);
        } finally {
            pendingWorkerRecreation = false;
        }
    }
}

/**
 * Dynamically update the encode worker concurrency.
 * BullMQ Worker supports changing concurrency at runtime via the concurrency property.
 */
export function setEncodeConcurrency(n: number) {
    if (n < 1) n = 1;
    currentConcurrency = n;
    encodeWorker.concurrency = n;
    console.log(`[Engine] Encode worker concurrency set to ${n}`);
}

/**
 * Update the rate limit (max jobs per hour).
 * BullMQ's limiter is set at worker construction time, so the worker must be recreated.
 * To avoid blocking the API request while an encode is running, recreation is performed
 * immediately if no jobs are active; otherwise it is deferred until active jobs finish.
 */
export async function setEncodeRateLimit(maxJobsPerHour: number) {
    currentMaxJobsPerHour = Math.max(0, Math.floor(maxJobsPerHour));
    const activeCount = await encodeQueue.getActiveCount();
    if (activeCount === 0) {
        await recreateEncodeWorker();
        console.log(`[Engine] Encode rate limit set to ${currentMaxJobsPerHour}/hour (worker recreated)`);
    } else {
        pendingWorkerRecreation = true;
        console.log(`[Engine] Rate limit change queued (${currentMaxJobsPerHour}/hour); will apply once active jobs finish`);
    }
}

// ==================== SCHEDULE WINDOW ENFORCEMENT (A2) ====================

/**
 * Check whether the current time falls within the configured schedule window.
 * Handles overnight windows (startTime > endTime means crossing midnight).
 */
function isWithinScheduleWindow(window: { enabled: boolean; startTime: string; endTime: string }): boolean {
    if (!window.enabled) return true;
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const [startH, startM] = window.startTime.split(':').map(Number);
    const [endH, endM] = window.endTime.split(':').map(Number);
    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;
    if (startMinutes === endMinutes) return true; // no restriction
    if (startMinutes < endMinutes) {
        // Same-day window
        return currentMinutes >= startMinutes && currentMinutes < endMinutes;
    }
    // Overnight window (crosses midnight)
    return currentMinutes >= startMinutes || currentMinutes < endMinutes;
}

export async function checkScheduleWindow() {
    try {
        const settings = await prisma.globalSettings.findUnique({ where: { id: '__singleton__' } });
        if (!settings) return;
        const window = JSON.parse(settings.scheduleWindow);
        const within = isWithinScheduleWindow(window);
        const previouslyPaused = queuePausedBySchedule;
        queuePausedBySchedule = !within;
        if (queuePausedBySchedule !== previouslyPaused) {
            await syncQueuePauseState();
            if (queuePausedBySchedule) {
                console.log(`[Engine] Outside schedule window — encoding queue paused${pausedByUser ? ' (already paused by user)' : ''}`);
            } else {
                console.log(`[Engine] Schedule window active — encoding queue ${pausedByUser ? 'still paused (pause manuelle)' : 'resumed'}`);
            }
        }
    } catch (err) {
        console.error('[Engine] Error checking schedule window:', err);
    }
}

// ==================== AUTO-SCAN SCHEDULER (A3) ====================

/**
 * Check all autoScan-enabled libraries and enqueue a scan for those whose
 * lastScan is older than their configured scanInterval (or never scanned).
 */
async function checkAutoScanLibraries() {
    try {
        if (pausedByUser) return; // pause globale : pas de nouveau scan planifié
        const libs = await prisma.library.findMany({ where: { autoScan: true } });
        const now = Date.now();
        let scheduled = 0;
        for (const lib of libs) {
            const intervalMs = (lib.scanInterval || 60) * 60 * 1000;
            const lastScanMs = lib.lastScan ? new Date(lib.lastScan).getTime() : 0;
            if (now - lastScanMs >= intervalMs) {
                await scanQueue.add('scan-library', { libraryId: lib.id });
                scheduled++;
            }
        }
        if (scheduled > 0) {
            console.log(`[Engine] Auto-scan: scheduled ${scheduled} library scan(s)`);
        }
    } catch (err) {
        console.error('[Engine] Error in auto-scan scheduler:', err);
    }
}

// Start background timers (60s cadence for both)
const SCHEDULE_CHECK_INTERVAL = 60_000;
setInterval(checkScheduleWindow, SCHEDULE_CHECK_INTERVAL);
setInterval(checkAutoScanLibraries, SCHEDULE_CHECK_INTERVAL);
// Run an initial check shortly after startup (give Redis time to connect)
setTimeout(checkScheduleWindow, 5_000);
setTimeout(checkAutoScanLibraries, 10_000);

// ==================== ENCODE QUEUE OPERATIONS ====================

// Sort options for the "to compress" list — the chosen sort also defines the encode queue order.
export const ENCODE_SORTS = [
    'size_desc', 'size_asc',
    'filename_asc', 'filename_desc',
    'duration_desc', 'duration_asc',
    'createdAt_desc', 'createdAt_asc',
] as const;
export type EncodeSort = typeof ENCODE_SORTS[number];

export function isEncodeSort(value: unknown): value is EncodeSort {
    return typeof value === 'string' && (ENCODE_SORTS as readonly string[]).includes(value);
}

export function encodeSortOrderBy(sort: EncodeSort): any {
    switch (sort) {
        case 'size_asc': return { originalSizeBytes: 'asc' };
        case 'size_desc': return { originalSizeBytes: 'desc' };
        case 'filename_asc': return { filename: 'asc' };
        case 'filename_desc': return { filename: 'desc' };
        case 'duration_asc': return { duration: 'asc' };
        case 'duration_desc': return { duration: 'desc' };
        case 'createdAt_asc': return { createdAt: 'asc' };
        case 'createdAt_desc': return { createdAt: 'desc' };
        default: return { originalSizeBytes: 'desc' };
    }
}

export async function getEncodeSort(): Promise<EncodeSort> {
    try {
        const settings = await prisma.globalSettings.findUnique({ where: { id: '__singleton__' } });
        if (settings && isEncodeSort(settings.encodeSort)) return settings.encodeSort;
    } catch (err) {
        console.error('[Engine] Could not read encodeSort setting:', err);
    }
    return 'size_desc';
}

/**
 * Re-order the waiting (not active) encode jobs to follow the current encodeSort.
 * Called when the user changes the sort on the "to compress" page.
 */
export async function reorderWaitingEncodeJobs(): Promise<number> {
    const waiting = await encodeQueue.getWaiting();
    if (waiting.length === 0) return 0;

    const waitingVideoIds = waiting
        .map((job) => job.data?.videoId)
        .filter((id): id is string => typeof id === 'string');
    if (waitingVideoIds.length === 0) return 0;

    const sort = await getEncodeSort();
    const videos = await prisma.video.findMany({
        where: {
            id: { in: waitingVideoIds },
            status: { in: ['SHOULD_COMPRESS', 'FORCE_COMPRESS'] },
            matchedProfileId: { not: null },
        },
        orderBy: encodeSortOrderBy(sort),
        select: { id: true },
    });

    for (const job of waiting) {
        try {
            await job.remove();
        } catch (err: any) {
            console.error(`[Engine] Failed to remove waiting job ${job.id}:`, err?.message);
        }
    }

    let reordered = 0;
    for (const video of videos) {
        try {
            await encodeQueue.add('encode-video', { videoId: video.id }, { jobId: `encode-${video.id}` });
            reordered++;
        } catch (err: any) {
            console.error(`[Engine] Failed to re-add job for video ${video.id}:`, err?.message);
        }
    }
    console.log(`[Engine] Re-ordered ${reordered} waiting encode job(s) (sort=${sort})`);
    return reordered;
}

/**
 * Check whether a video currently has an active encode job in BullMQ.
 * Used to avoid duplicate encodes or deleting a video mid-encode.
 */
export async function isEncodeJobActive(videoId: string): Promise<boolean> {
    const job = await Job.fromId(encodeQueue, `encode-${videoId}`);
    if (!job) return false;
    const state = await job.getState();
    return state === 'active';
}

/** Current BullMQ state of a video's encode job (waiting | active | completed | failed | delayed) or null. */
export async function getEncodeJobState(videoId: string): Promise<string | null> {
    try {
        const job = await Job.fromId(encodeQueue, `encode-${videoId}`);
        if (!job) return null;
        return await job.getState();
    } catch {
        return null;
    }
}

/**
 * Enqueue all SHOULD_COMPRESS and FORCE_COMPRESS videos for encoding.
 * Uses jobId based on videoId for O(1) BullMQ deduplication.
 * Existing jobs (including failed) are removed before re-enqueue so they can be retried.
 * Jobs that are currently active are skipped to avoid duplicate encodes.
 * Returns the number of jobs enqueued.
 */
export async function enqueueVideosForEncoding(): Promise<number> {
    const sort = await getEncodeSort();
    const videos = await prisma.video.findMany({
        where: {
            status: { in: ['SHOULD_COMPRESS', 'FORCE_COMPRESS'] },
            matchedProfileId: { not: null },
        },
        orderBy: encodeSortOrderBy(sort),
        select: { id: true, filename: true },
    });

    let enqueued = 0;
    for (const video of videos) {
        const jobId = `encode-${video.id}`;
        try {
            if (await isEncodeJobActive(video.id)) {
                console.log(`[Engine] Video ${video.id} is already being encoded, skipping re-enqueue`);
                continue;
            }
            // Remove any existing non-active job (completed, failed, waiting, delayed) to allow re-enqueue
            await encodeQueue.remove(jobId);
            await encodeQueue.add('encode-video', { videoId: video.id }, { jobId });
            enqueued++;
        } catch (err: any) {
            console.error(`[Engine] Failed to enqueue video ${video.id}:`, err.message);
        }
    }

    console.log(`[Engine] Enqueued ${enqueued} videos for encoding (out of ${videos.length} ready, sort=${sort})`);
    return enqueued;
}

/**
 * Enqueue a single video for encoding (used for FORCE_COMPRESS action).
 * If the video is already being encoded, throws an error to avoid duplicate jobs.
 */
export async function enqueueSingleVideo(videoId: string): Promise<void> {
    const jobId = `encode-${videoId}`;
    if (await isEncodeJobActive(videoId)) {
        throw new Error('Video is currently being encoded');
    }
    await encodeQueue.remove(jobId);
    await encodeQueue.add('encode-video', { videoId }, { jobId });
}

/**
 * Get queue status (pending and active jobs count).
 */
export async function getQueueStatus(): Promise<{
    waiting: number;
    active: number;
    completed: number;
    failed: number;
}> {
    const [waiting, active, completed, failed] = await Promise.all([
        encodeQueue.getWaitingCount(),
        encodeQueue.getActiveCount(),
        encodeQueue.getCompletedCount(),
        encodeQueue.getFailedCount(),
    ]);

    return { waiting, active, completed, failed };
}

console.log('[Engine] Encode queue, scan queue, schedule window, and auto-scan scheduler initialized');