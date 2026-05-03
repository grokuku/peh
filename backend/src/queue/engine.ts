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

// Encode worker: processes encode jobs
let currentConcurrency = 1;

const encodeWorker = new Worker('encode', async (job: Job) => {
    const { videoId } = job.data;
    console.log(`[EncodeWorker] Processing encode job for video ${videoId}`);
    
    try {
        await executeEncodeJob(videoId);
    } catch (err) {
        console.error(`[EncodeWorker] Encode failed for video ${videoId}:`, err);
        throw err; // Re-throw so BullMQ marks the job as failed
    }
}, {
    connection: redisConnection,
    concurrency: currentConcurrency,
});

// Initialize concurrency from persisted GlobalSettings at startup
(async () => {
    try {
        const settings = await prisma.globalSettings.findUnique({ where: { id: '__singleton__' } });
        if (settings?.maxConcurrentJobs) {
            currentConcurrency = settings.maxConcurrentJobs;
            encodeWorker.concurrency = currentConcurrency;
            console.log(`[Engine] Initialized concurrency from settings: ${currentConcurrency}`);
        }
    } catch (err) {
        console.error('[Engine] Could not load settings for concurrency, using default:', err);
    }
})();

/**
 * Dynamically update the encode worker concurrency.
 * BullMQ Worker supports changing concurrency at runtime via the concurrency property.
 * This is applied on the next job pickup, not on currently running jobs.
 */
export function setEncodeConcurrency(n: number) {
    if (n < 1) n = 1;
    currentConcurrency = n;
    // BullMQ Worker exposes concurrency as a writable property for runtime updates
    encodeWorker.concurrency = n;
    console.log(`[Engine] Encode worker concurrency set to ${n}`);
}

encodeWorker.on('completed', (job) => {
    console.log(`[EncodeWorker] Job ${job.id} completed successfully`);
});

encodeWorker.on('failed', (job, err) => {
    console.error(`[EncodeWorker] Job ${job?.id} failed:`, err.message);
});

/**
 * Enqueue all SHOULD_COMPRESS and FORCE_COMPRESS videos for encoding.
 * This is typically called after a scan/match cycle or manually.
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
            // Non-fatal for batch operations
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
 * Reuses the existing encodeQueue instance — no ephemeral connections.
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

console.log('[Engine] Encode queue and worker initialized');