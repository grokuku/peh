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

verifyRedisConnection().catch(() => {});

async function verifyRedisConnection() {
    try {
        const client = await encodeQueue.client;
        await client.ping();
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
    });
    worker.on('failed', (job, err) => {
        console.error(`[EncodeWorker] Job ${job?.id} failed:`, err.message);
    });

    return worker;
}

let encodeWorker = createEncodeWorker(currentConcurrency, currentMaxJobsPerHour);

// Initialize concurrency + rate limit from persisted GlobalSettings at startup
(async () => {
    try {
        const settings = await prisma.globalSettings.findUnique({ where: { id: '__singleton__' } });
        if (settings) {
            currentConcurrency = settings.maxConcurrentJobs || 1;
            currentMaxJobsPerHour = settings.maxJobsPerHour || 0;
            // Recreate the worker with persisted settings (limiter must be set at creation)
            const oldWorker = encodeWorker;
            encodeWorker = createEncodeWorker(currentConcurrency, currentMaxJobsPerHour);
            await oldWorker.close();
            console.log(`[Engine] Initialized from settings: concurrency=${currentConcurrency}, maxJobsPerHour=${currentMaxJobsPerHour}`);
        }
    } catch (err) {
        console.error('[Engine] Could not load settings, using defaults:', err);
    }
})();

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
 * Update the rate limit (max jobs per hour). Requires recreating the worker
 * because BullMQ's limiter is set at construction time.
 * The old worker is closed gracefully; active jobs finish before the new one takes over.
 */
export async function setEncodeRateLimit(maxJobsPerHour: number) {
    currentMaxJobsPerHour = Math.max(0, Math.floor(maxJobsPerHour));
    const oldWorker = encodeWorker;
    encodeWorker = createEncodeWorker(currentConcurrency, currentMaxJobsPerHour);
    await oldWorker.close();
    console.log(`[Engine] Encode rate limit set to ${currentMaxJobsPerHour}/hour (worker recreated)`);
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

let queuePausedBySchedule = false;

async function checkScheduleWindow() {
    try {
        const settings = await prisma.globalSettings.findUnique({ where: { id: '__singleton__' } });
        if (!settings) return;
        const window = JSON.parse(settings.scheduleWindow);
        const within = isWithinScheduleWindow(window);
        if (within && queuePausedBySchedule) {
            await encodeQueue.resume();
            queuePausedBySchedule = false;
            console.log(`[Engine] Schedule window active — encoding queue resumed`);
        } else if (!within && !queuePausedBySchedule) {
            await encodeQueue.pause();
            queuePausedBySchedule = true;
            console.log(`[Engine] Outside schedule window — encoding queue paused`);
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

/**
 * Enqueue all SHOULD_COMPRESS and FORCE_COMPRESS videos for encoding.
 * Uses jobId based on videoId for O(1) BullMQ deduplication.
 * Existing jobs (including failed) are removed before re-enqueue so they can be retried.
 * Returns the number of jobs enqueued.
 */
export async function enqueueVideosForEncoding(): Promise<number> {
    const videos = await prisma.video.findMany({
        where: {
            status: { in: ['SHOULD_COMPRESS', 'FORCE_COMPRESS'] },
            matchedProfileId: { not: null },
        },
        select: { id: true, filename: true },
    });

    let enqueued = 0;
    for (const video of videos) {
        const jobId = `encode-${video.id}`;
        try {
            // Remove any existing job (completed, failed, etc.) to allow re-enqueue
            await encodeQueue.remove(jobId);
            await encodeQueue.add('encode-video', { videoId: video.id }, { jobId });
            enqueued++;
        } catch (err: any) {
            console.error(`[Engine] Failed to enqueue video ${video.id}:`, err.message);
        }
    }

    console.log(`[Engine] Enqueued ${enqueued} videos for encoding (out of ${videos.length} ready)`);
    return enqueued;
}

/**
 * Enqueue a single video for encoding (used for FORCE_COMPRESS action).
 * Removes any existing job first to allow retry.
 */
export async function enqueueSingleVideo(videoId: string): Promise<void> {
    const jobId = `encode-${videoId}`;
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