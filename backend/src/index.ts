import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { prisma } from './config/prisma';
import { setEncodeConcurrency, setEncodeRateLimit, enqueueSingleVideo, enqueueVideosForEncoding, encodeQueue, scanQueue, getQueueStatus, isEncodeJobActive, checkScheduleWindow } from './queue/engine';
import { matchLibraryVideos } from './services/matcher';
import { restoreVideo } from './services/docker';

import './queue/worker';
import './queue/engine';

// BigInt serialization: convert to string for JSON responses to avoid precision loss
function serializeBigInt(obj: any): any {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'bigint') return obj.toString();
    if (Array.isArray(obj)) return obj.map(serializeBigInt);
    if (typeof obj === 'object') {
        const result: any = {};
        for (const key of Object.keys(obj)) {
            result[key] = serializeBigInt(obj[key]);
        }
        return result;
    }
    return obj;
}

// Safe JSON parse for profileIds with fallback
function parseProfileIds(raw: string): string[] {
    try {
        return JSON.parse(raw);
    } catch {
        return [];
    }
}

// ========== Zod Validation Schemas ==========

// Validate bitrate bracket format
function validateBrBracket(brBracket?: string | null): boolean {
    if (!brBracket) return true;
    const match = brBracket.match(/^(\d*):(\d*)$/);
    if (!match) return false;
    const min = match[1] ? parseInt(match[1]) : null;
    const max = match[2] ? parseInt(match[2]) : null;
    if (min != null && max != null && min >= max) return false;
    return true;
}

const profileCreateSchema = z.object({
    name: z.string().min(1, 'Name is required'),
    description: z.string().nullable().optional(),
    type: z.enum(['ENCODE', 'REMUX']).default('ENCODE'),
    minDuration: z.number().int().positive().nullable().optional(),
    maxDuration: z.number().int().positive().nullable().optional(),
    minResolution: z.number().int().positive().nullable().optional(),
    maxResolution: z.number().int().positive().nullable().optional(),
    minSize: z.number().int().positive().nullable().optional(),
    maxSize: z.number().int().positive().nullable().optional(),
    encoder: z.string().nullable().optional(),
    container: z.string().nullable().optional(),
    videoCQ: z.number().int().min(10).max(51).nullable().optional(),
    videoMaxRate: z.number().int().positive().nullable().optional(),
    noCrop: z.boolean().default(false),
    defaultLanguage: z.string().nullable().optional(),
    unknownLanguage: z.string().nullable().optional(),
    originalLanguage: z.string().nullable().optional(),
    audioFilter: z.string().nullable().optional(),
    textFilter: z.string().nullable().optional(),
    cleanForceFlag: z.boolean().default(false),
    noStreamsRename: z.boolean().default(false),
    brBracket: z.string().nullable().optional(),
    tagFilter: z.string().nullable().optional(),
    maxGrowthRatio: z.number().int().positive().nullable().optional(),
    noFilterRemux: z.boolean().default(false),
    noGrowthRemux: z.boolean().default(false),
    threads: z.number().int().min(1).max(32).nullable().optional(),
    noBackup: z.boolean().default(false),
    backupDir: z.string().nullable().optional(),
    tmpDir: z.string().nullable().optional(),
    forceEncode: z.boolean().default(false),
});

const profileUpdateSchema = profileCreateSchema.partial();

const libraryCreateSchema = z.object({
    name: z.string().min(1, 'Le nom est requis').trim(),
    path: z.string().min(1, 'Le chemin est requis').trim(),
    description: z.string().nullable().optional(),
    autoScan: z.boolean().default(false),
    scanInterval: z.number().int().positive().default(60),
    profileIds: z.array(z.string()).default([]),
});

const libraryUpdateSchema = z.object({
    name: z.string().min(1).trim().optional(),
    path: z.string().min(1).trim().optional(),
    description: z.string().nullable().optional(),
    autoScan: z.boolean().optional(),
    scanInterval: z.number().int().positive().optional(),
    profileIds: z.array(z.string()).optional(),
});

const settingsUpdateSchema = z.object({
    maxConcurrentJobs: z.number().int().min(1).max(16).optional(),
    maxJobsPerHour: z.number().int().min(0).max(1000).optional(),
    scheduleWindow: z.object({
        enabled: z.boolean(),
        startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM requis'),
        endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Format HH:MM requis'),
    }).optional(),
});

const videoOverrideSchema = z.object({
    status: z.enum(['BYPASSED', 'FORCE_COMPRESS']),
    reason: z.string().max(500).optional(), // User-provided reason (stored when status is BYPASSED)
});

const videoOverrideBulkSchema = z.object({
    videoIds: z.array(z.string()).min(1, 'Au moins une vidéo requise'),
    status: z.enum(['BYPASSED', 'FORCE_COMPRESS']),
    reason: z.string().max(500).optional(), // User-provided reason (applied to all videos)
});

// Validate that a given path resolves inside the allowed FS_ROOT
function isPathWithinRoot(userPath: string): boolean {
    const root = path.resolve(FS_ROOT);
    if (root === '/') return true;
    const resolved = path.resolve(root, userPath);
    return resolved === root || resolved.startsWith(root + path.sep);
}

const app = express();
const PORT = process.env.PORT || 3000;
const FS_ROOT = process.env.FS_ROOT || '/';

// CORS middleware (needed for dev mode where frontend runs on a different port)
app.use(cors());

app.use(express.json());

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', message: 'PEH Backend is running' });
});

// --- Global Settings (Singleton with upsert) ---
async function getOrCreateSettings() {
    const settings = await prisma.globalSettings.upsert({
        where: { id: '__singleton__' },
        update: {},
        create: {
            id: '__singleton__',
            maxConcurrentJobs: 1,
            maxJobsPerHour: 0,
            scheduleWindow: JSON.stringify({ enabled: false, startTime: '22:00', endTime: '08:00' }),
        }
    });
    return settings;
}

app.get('/api/settings', async (req, res) => {
    try {
        const settings = await getOrCreateSettings();
        res.json({
            ...settings,
            scheduleWindow: JSON.parse(settings.scheduleWindow),
        });
    } catch (err) {
        console.error('Error fetching settings:', err);
        res.status(500).json({ error: 'Failed to fetch settings' });
    }
});

app.put('/api/settings', async (req, res) => {
    try {
        const parsed = settingsUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
            return;
        }
        const data = parsed.data;
        const current = await getOrCreateSettings();
        const updateData: any = {};

        if (data.maxConcurrentJobs !== undefined) {
            updateData.maxConcurrentJobs = data.maxConcurrentJobs;
        }
        if (data.maxJobsPerHour !== undefined) {
            updateData.maxJobsPerHour = data.maxJobsPerHour;
        }
        if (data.scheduleWindow !== undefined) {
            updateData.scheduleWindow = JSON.stringify(data.scheduleWindow);
        }

        const updated = await prisma.globalSettings.update({
            where: { id: current.id },
            data: updateData,
        });

        if (data.maxConcurrentJobs !== undefined) {
            try {
                setEncodeConcurrency(data.maxConcurrentJobs);
            } catch (err) {
                console.error('Error updating encode concurrency:', err);
            }
        }
        if (data.maxJobsPerHour !== undefined) {
            try {
                await setEncodeRateLimit(data.maxJobsPerHour);
            } catch (err) {
                console.error('Error updating encode rate limit:', err);
            }
        }
        if (data.scheduleWindow !== undefined) {
            try {
                await checkScheduleWindow();
            } catch (err) {
                console.error('Error applying schedule window:', err);
            }
        }

        res.json({
            ...updated,
            scheduleWindow: JSON.parse(updated.scheduleWindow),
        });
    } catch (err) {
        console.error('Error updating settings:', err);
        res.status(500).json({ error: 'Failed to update settings' });
    }
});

// --- Profiles CRUD ---
app.get('/api/profiles', async (req, res) => {
    try {
        const profiles = await prisma.compressionProfile.findMany({
            orderBy: { createdAt: 'desc' }
        });
        res.json(profiles);
    } catch (err) {
        console.error('Error fetching profiles:', err);
        res.status(500).json({ error: 'Failed to fetch profiles' });
    }
});

app.post('/api/profiles', async (req, res) => {
    try {
        const parsed = profileCreateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
            return;
        }
        
        // Validate bitrate bracket format
        if (!validateBrBracket(parsed.data.brBracket)) {
            res.status(400).json({ error: 'Format invalide pour la plage de bitrate. Utilisez min:max (ex: 10000:16000, :16000, 10000:). Si les deux sont présents, min doit être strictement inférieur à max.' });
            return;
        }
        const profile = await prisma.compressionProfile.create({ data: parsed.data });
        res.json(profile);
    } catch (err) {
        console.error('Error creating profile:', err);
        res.status(500).json({ error: 'Failed to create profile' });
    }
});

app.put('/api/profiles/:id', async (req, res) => {
    try {
        const parsed = profileUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
            return;
        }
        
        // Validate bitrate bracket format
        if (parsed.data.brBracket !== undefined && !validateBrBracket(parsed.data.brBracket)) {
            res.status(400).json({ error: 'Format invalide pour la plage de bitrate. Utilisez min:max (ex: 10000:16000, :16000, 10000:). Si les deux sont présents, min doit être strictement inférieur à max.' });
            return;
        }
        const { id } = req.params;
        const profile = await prisma.compressionProfile.update({
            where: { id },
            data: parsed.data,
        });
        res.json(profile);
    } catch (err) {
        console.error('Error updating profile:', err);
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

app.delete('/api/profiles/:id', async (req, res) => {
    try {
        const { id } = req.params;
        await prisma.compressionProfile.delete({ where: { id } });
        res.json({ success: true });
    } catch (err) {
        console.error('Error deleting profile:', err);
        res.status(500).json({ error: 'Failed to delete profile' });
    }
});

// --- Libraries CRUD ---
app.get('/api/libraries', async (req, res) => {
    try {
        const libs = await prisma.library.findMany({
            include: {
                _count: { select: { videos: true } }
            }
        });
        
        const sizes = await prisma.video.groupBy({
            by: ['libraryId'],
            _sum: { originalSizeBytes: true }
        });

        const parsedLibs = libs.map(l => {
            const libSizeInfo = sizes.find(s => s.libraryId === l.id);
            const libSize = libSizeInfo?._sum?.originalSizeBytes || 0n;
            
            return {
                ...l,
                profileIds: parseProfileIds(l.profileIds),
                videoCount: l._count.videos,
                totalSize: serializeBigInt(libSize),
            };
        });
        res.json(parsedLibs);
    } catch (err) {
        console.error('Error fetching libraries:', err);
        res.status(500).json({ error: 'Failed to fetch libraries' });
    }
});

app.post('/api/libraries', async (req, res) => {
    try {
        const parsed = libraryCreateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
            return;
        }
        const data = parsed.data;
        if (!isPathWithinRoot(data.path)) {
            res.status(400).json({ error: 'Library path is outside the allowed root directory' });
            return;
        }
        const lib = await prisma.library.create({
            data: {
                name: data.name,
                path: data.path,
                description: data.description,
                autoScan: data.autoScan,
                scanInterval: data.scanInterval,
                profileIds: JSON.stringify(data.profileIds),
            }
        });
        res.json({ ...lib, profileIds: parseProfileIds(lib.profileIds), videoCount: 0, totalSize: '0' });
    } catch (err) {
        console.error('Error creating library:', err);
        res.status(500).json({ error: 'Failed to create library' });
    }
});

app.put('/api/libraries/:id', async (req, res) => {
    try {
        const parsed = libraryUpdateSchema.safeParse(req.body);
        if (!parsed.success) {
            res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
            return;
        }
        const { id } = req.params;
        const data = parsed.data;
        if (data.path !== undefined && !isPathWithinRoot(data.path)) {
            res.status(400).json({ error: 'Library path is outside the allowed root directory' });
            return;
        }
        const updateData: any = { ...data };
        if (data.profileIds !== undefined) {
            updateData.profileIds = JSON.stringify(data.profileIds);
        }
        if (data.description === null) {
            updateData.description = null;
        }
        const lib = await prisma.library.update({
            where: { id },
            data: updateData,
        });
        res.json({ ...lib, profileIds: parseProfileIds(lib.profileIds) });
    } catch (err) {
        console.error('Error updating library:', err);
        res.status(500).json({ error: 'Failed to update library' });
    }
});

app.delete('/api/libraries/:id', async (req, res) => {
    try {
        const { id } = req.params;
        // Check for active encode jobs on any video in this library
        const videos = await prisma.video.findMany({ where: { libraryId: id }, select: { id: true } });
        for (const video of videos) {
            if (await isEncodeJobActive(video.id)) {
                res.status(409).json({ error: 'Cannot delete library while videos are being encoded' });
                return;
            }
        }
        await prisma.library.delete({ where: { id } });
        res.json({ success: true });
    } catch (err) {
        console.error('Error deleting library:', err);
        res.status(500).json({ error: 'Failed to delete library' });
    }
});

// --- Videos API ---

// Legacy generic endpoint (Limited to 100 to prevent crash)
app.get('/api/videos', async (req, res) => {
    try {
        const videos = await prisma.video.findMany({ take: 100 });
        res.json(serializeBigInt(videos));
    } catch (err) {
        console.error('Error fetching videos:', err);
        res.status(500).json({ error: 'Failed to fetch videos' });
    }
});

// Valid sortable fields for paginated endpoint
const VALID_SORT_FIELDS = ['filename', 'status', 'createdAt', 'originalSizeBytes', 'duration', 'bitrate', 'videoCodec', 'matchedProfileId'];

// Server-side paginated endpoint for LibraryDetail
app.get('/api/libraries/:id/videos', async (req, res) => {
    try {
        const { id } = req.params;
        const page = Math.max(parseInt(req.query.page as string) || 1, 1);
        const rawLimit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 200);
        const sortBy = VALID_SORT_FIELDS.includes(req.query.sortBy as string) ? (req.query.sortBy as string) : 'filename';
        const sortOrder = req.query.sortOrder === 'desc' ? 'desc' : 'asc';
        
        const search = req.query.search as string;
        const status = req.query.status as string;
        const excludeStatus = req.query.excludeStatus as string;
        const codec = req.query.codec as string;
        const isCompressedStr = req.query.isCompressed as string;

        const where: any = { libraryId: id };

        if (search) {
            where.filename = { contains: search };
        }
        if (status && status !== 'all') {
            where.status = status;
        } else if (excludeStatus && excludeStatus !== 'all') {
            where.status = { not: excludeStatus };
        }
        if (codec && codec !== 'all') {
            where.videoCodec = codec;
        }
        if (isCompressedStr === 'true') {
            where.compressedSizeBytes = { not: null };
        } else if (isCompressedStr === 'false') {
            where.compressedSizeBytes = null;
        }

        const skip = (page - 1) * rawLimit;

        const [total, videos] = await prisma.$transaction([
            prisma.video.count({ where }),
            prisma.video.findMany({
                where,
                orderBy: { [sortBy]: sortOrder },
                skip,
                take: rawLimit
            })
        ]);

        const [videosByProfile, videosCompressed] = await Promise.all([
    prisma.video.findMany({
      where: { libraryId: id },
      select: { matchedProfileId: true },
    }),
    prisma.video.findMany({
      where: { libraryId: id, compressedSizeBytes: { not: null } },
      select: { originalSizeBytes: true, compressedSizeBytes: true },
    }),
  ]);

  const profileCounts: Record<string, number> = {};
  videosByProfile.forEach((v) => {
    const pid = v.matchedProfileId || 'none';
    profileCounts[pid] = (profileCounts[pid] || 0) + 1;
  });

  const compressedStats = {
    count: videosCompressed.length,
    originalSize: 0n,
    compressedSize: 0n,
  };
  videosCompressed.forEach((v) => {
    compressedStats.originalSize += v.originalSizeBytes || 0n;
    compressedStats.compressedSize += v.compressedSizeBytes || 0n;
  });

  res.json({
    data: serializeBigInt(videos),
    total,
    page,
    totalPages: Math.ceil(total / rawLimit),
    profileCounts,
    compressedStats: {
      count: compressedStats.count,
      originalSize: serializeBigInt(compressedStats.originalSize),
      compressedSize: serializeBigInt(compressedStats.compressedSize),
      spaceSaved: serializeBigInt(
        compressedStats.originalSize > compressedStats.compressedSize
          ? compressedStats.originalSize - compressedStats.compressedSize
          : 0n
      ),
    },
  });
    } catch (err) {
        console.error('Error fetching library videos:', err);
        res.status(500).json({ error: 'Failed to fetch library videos' });
    }
});

// --- Video Actions ---

// Delete a video from the database
app.delete('/api/videos/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const video = await prisma.video.findUnique({ where: { id } });
        if (!video) {
            res.status(404).json({ error: 'Video not found' });
            return;
        }
        // Refuse deletion if an encode is currently running for this video
        if (await isEncodeJobActive(id)) {
            res.status(409).json({ error: 'Cannot delete video while it is being encoded' });
            return;
        }
        // Also remove any pending encode job
        try {
            await encodeQueue.remove(`encode-${id}`);
        } catch (e) {
            // Job may not exist, ignore
        }
        await prisma.video.delete({ where: { id } });
        res.json({ success: true });
    } catch (err) {
        console.error('Error deleting video:', err);
        res.status(500).json({ error: 'Failed to delete video' });
    }
});

// Retry a video in ERROR state — resets to UNTESTED so it gets rescanned
app.post('/api/videos/:id/retry', async (req, res) => {
    try {
        const { id } = req.params;
        const video = await prisma.video.findUnique({ where: { id } });
        if (!video) {
            res.status(404).json({ error: 'Video not found' });
            return;
        }
        if (video.status !== 'ERROR') {
            res.status(400).json({ error: 'Can only retry videos in ERROR state' });
            return;
        }
        await prisma.video.update({
            where: { id },
            data: {
                status: 'UNTESTED',
                encodeError: null,
                matchedProfileId: null,
            },
        });
        // Re-run matcher for this video's library
        await matchLibraryVideos(video.libraryId);
        res.json({ success: true, status: 'UNTESTED' });
    } catch (err) {
        console.error('Error retrying video:', err);
        res.status(500).json({ error: 'Failed to retry video' });
    }
});

// Restore a video from its Pouille Encoder backup
app.post('/api/videos/:id/restore', async (req, res) => {
    try {
        const { id } = req.params;
        const video = await prisma.video.findUnique({ where: { id } });
        if (!video) {
            res.status(404).json({ error: 'Video not found' });
            return;
        }
        if (!video.compressedSizeBytes) {
            res.status(400).json({ error: 'Video has not been compressed, nothing to restore' });
            return;
        }
        if (await isEncodeJobActive(id)) {
            res.status(409).json({ error: 'Cannot restore video while it is being encoded' });
            return;
        }
        const result = await restoreVideo(id);
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('Error restoring video:', err);
        res.status(500).json({ error: 'Failed to restore video' });
    }
});

// --- Global Stats API ---
app.get('/api/stats', async (req, res) => {
    try {
        const statusCounts = await prisma.video.groupBy({
            by: ['status'],
            _count: { id: true }
        });

        const sizeAgg = await prisma.video.aggregate({
            _sum: { 
                originalSizeBytes: true,
                compressedSizeBytes: true
            }
        });

        const savedAgg = await prisma.video.aggregate({
            _sum: { 
                originalSizeBytes: true,
                compressedSizeBytes: true
            },
            where: { 
                compressedSizeBytes: { not: null } 
            }
        });

        const stats = {
            total: 0,
            UNTESTED: 0,
            SIZE_OK: 0,
            SHOULD_COMPRESS: 0,
            COMPRESSING: 0,
            BYPASSED: 0,
            FORCE_COMPRESS: 0,
            ERROR: 0,
            totalOriginalSize: sizeAgg._sum.originalSizeBytes ? Number(sizeAgg._sum.originalSizeBytes) : 0,
            totalCompressedSize: sizeAgg._sum.compressedSizeBytes ? Number(sizeAgg._sum.compressedSizeBytes) : 0,
            totalSpaceSaved: (savedAgg._sum.originalSizeBytes || 0n) - (savedAgg._sum.compressedSizeBytes || 0n) > 0n
                ? Number((savedAgg._sum.originalSizeBytes || 0n) - (savedAgg._sum.compressedSizeBytes || 0n))
                : 0
        };

        statusCounts.forEach((item: any) => {
            if (item.status in stats) {
                (stats as any)[item.status] = item._count.id;
            }
            stats.total += item._count.id;
        });

        res.json(stats);
    } catch (err) {
        console.error('Error fetching global stats:', err);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// --- Library-level stats for Libraries page ---
app.get('/api/libraries/stats', async (req, res) => {
    try {
        const statusCounts = await prisma.video.groupBy({
            by: ['libraryId', 'status'],
            _count: { id: true }
        });

        const result: Record<string, any> = {};
        const libraries = await prisma.library.findMany({ select: { id: true } });
        for (const lib of libraries) {
            result[lib.id] = {
                total: 0,
                UNTESTED: 0,
                SIZE_OK: 0,
                SHOULD_COMPRESS: 0,
                COMPRESSING: 0,
                BYPASSED: 0,
                FORCE_COMPRESS: 0,
                ERROR: 0
            };
        }

        for (const item of statusCounts) {
            const libStats = result[item.libraryId];
            if (libStats && item.status in libStats) {
                libStats[item.status] = item._count.id;
            }
            if (libStats) {
                libStats.total += item._count.id;
            }
        }

        res.json(result);
    } catch (err) {
        console.error('Error fetching library stats:', err);
        res.status(500).json({ error: 'Failed to fetch library stats' });
    }
});

// Stats endpoint for LibraryDetail header
app.get('/api/libraries/:id/stats', async (req, res) => {
    try {
        const { id } = req.params;
        
        const statusCounts = await prisma.video.groupBy({
            by: ['status'],
            where: { libraryId: id },
            _count: { id: true }
        });

        const sizeAgg = await prisma.video.aggregate({
            where: { libraryId: id },
            _sum: { originalSizeBytes: true }
        });

        const stats = {
            total: 0,
            UNTESTED: 0,
            SIZE_OK: 0,
            SHOULD_COMPRESS: 0,
            COMPRESSING: 0,
            BYPASSED: 0,
            FORCE_COMPRESS: 0,
            ERROR: 0,
            totalSize: sizeAgg._sum.originalSizeBytes ? Number(sizeAgg._sum.originalSizeBytes) : 0
        };

        statusCounts.forEach((item: any) => {
            if (item.status in stats) {
                (stats as any)[item.status] = item._count.id;
            }
            stats.total += item._count.id;
        });

        res.json(stats);
    } catch (err) {
        console.error('Error fetching stats:', err);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// Filesystem browser — restricted to FS_ROOT (async)
app.get('/api/fs/list', async (req, res) => {
    const dir = (req.query.path as string) || '/';
    try {
        const root = path.resolve(FS_ROOT);
        const targetPath = path.resolve(root, dir);
        if (root !== '/' && !targetPath.startsWith(root + path.sep) && targetPath !== root) {
            res.status(400).json({ error: 'Access denied: path outside allowed root' });
            return;
        }
        const files = await fs.promises.readdir(targetPath, { withFileTypes: true });
        
        const result = files.map(file => ({
            name: file.name,
            isDirectory: file.isDirectory(),
            path: path.join(targetPath, file.name)
        }));
        
        res.json(result);
    } catch (err) {
        console.error(`Error reading directory ${dir}:`, err);
        res.status(500).json({ error: 'Cannot read directory' });
    }
});

app.post('/api/libraries/:id/scan', async (req, res) => {
    const { id } = req.params;
    const force = req.query.force === 'true';
    try {
        await scanQueue.add('scan-library', { libraryId: id, force });
        res.json({ status: 'queued', message: 'Scan job added to queue' });
    } catch (err) {
        console.error(`Error queuing scan for library ${id}:`, err);
        res.status(500).json({ error: 'Failed to queue scan' });
    }
});

// Get active/pending scan jobs with their progress
app.get('/api/scans/active', async (req, res) => {
    try {
        const [active, waiting] = await Promise.all([
            scanQueue.getActive(),
            scanQueue.getWaiting(),
        ]);
        const scans: { libraryId: string; state: string; progress: number }[] = [];
        for (const job of [...active, ...waiting]) {
            const libId = job.data.libraryId;
            if (libId) {
                scans.push({
                    libraryId: libId,
                    state: active.includes(job) ? 'scanning' : 'waiting',
                    progress: typeof job.progress === 'number' ? job.progress : 0,
                });
            }
        }
        res.json(scans);
    } catch (err) {
        console.error('Error fetching active scans:', err);
        res.status(500).json({ error: 'Failed to fetch active scans' });
    }
});

// Re-run matcher for all UNTESTED/SHOULD_COMPRESS videos in a library
app.post('/api/libraries/:id/match', async (req, res) => {
    const { id } = req.params;
    try {
        const result = await matchLibraryVideos(id);
        res.json(result);
    } catch (err) {
        console.error(`Error running matcher for library ${id}:`, err);
        res.status(500).json({ error: 'Failed to run matcher' });
    }
});

// --- Video override bulk (BYPASSED / FORCE_COMPRESS) ---
app.post('/api/videos/override-bulk', async (req, res) => {
    const parsed = videoOverrideBulkSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
        return;
    }
    const { videoIds, status, reason } = parsed.data;

    try {
        const results = { updated: 0, enqueued: 0, errors: 0 };

        for (const id of videoIds) {
            try {
                const video = await prisma.video.findUnique({ where: { id } });
                if (!video) {
                    results.errors++;
                    continue;
                }

                const updateData: any = { status };
                // Store bypass reason when excluding; clear it when re-including/forcing
                if (status === 'BYPASSED') {
                    updateData.bypassReason = reason || null;
                } else {
                    updateData.bypassReason = null;
                }
                if (status === 'FORCE_COMPRESS' && !video.matchedProfileId) {
                    const library = await prisma.library.findUnique({ where: { id: video.libraryId } });
                    if (library) {
                        const profileIds: string[] = JSON.parse(library.profileIds || '[]');
                        if (profileIds.length > 0) {
                            updateData.matchedProfileId = profileIds[0];
                        }
                    }
                }

                await prisma.video.update({ where: { id }, data: updateData });
                results.updated++;

                if (status === 'FORCE_COMPRESS') {
                    try {
                        await enqueueSingleVideo(id);
                        results.enqueued++;
                    } catch (err) {
                        console.error(`Error enqueuing forced video ${id}:`, err);
                    }
                }
            } catch (err) {
                console.error(`Error overriding video ${id}:`, err);
                results.errors++;
            }
        }

        res.json(results);
    } catch (err) {
        console.error('Error in bulk override:', err);
        res.status(500).json({ error: 'Failed to perform bulk override' });
    }
});

// --- Video override single (BYPASSED / FORCE_COMPRESS) ---
app.post('/api/videos/:id/override', async (req, res) => {
    const parsed = videoOverrideSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
        return;
    }
    const { id } = req.params;
    const { status, reason } = parsed.data;

    try {
        const video = await prisma.video.findUnique({ where: { id } });
        if (!video) {
            res.status(404).json({ error: 'Video not found' });
            return;
        }

        const updateData: any = { status };
        // Store bypass reason when excluding; clear it when re-including/forcing
        if (status === 'BYPASSED') {
            updateData.bypassReason = reason || null;
        } else {
            updateData.bypassReason = null;
        }
        if (status === 'FORCE_COMPRESS' && !video.matchedProfileId) {
            const library = await prisma.library.findUnique({ where: { id: video.libraryId } });
            if (library) {
                const profileIds: string[] = JSON.parse(library.profileIds || '[]');
                if (profileIds.length > 0) {
                    updateData.matchedProfileId = profileIds[0];
                }
            }
        }

        await prisma.video.update({ where: { id }, data: updateData });

        if (status === 'FORCE_COMPRESS') {
            try {
                await enqueueSingleVideo(id);
            } catch (err) {
                console.error(`Error enqueuing forced video ${id}:`, err);
            }
        }

        res.json({ success: true, status });
    } catch (err) {
        console.error(`Error overriding video ${id}:`, err);
        res.status(500).json({ error: 'Failed to override video status' });
    }
});

// --- Encode queue management ---
app.post('/api/encode/enqueue', async (req, res) => {
    try {
        const count = await enqueueVideosForEncoding();
        res.json({ enqueued: count });
    } catch (err) {
        console.error('Error enqueueing videos:', err);
        res.status(500).json({ error: 'Failed to enqueue videos' });
    }
});

app.get('/api/jobs/status', async (req, res) => {
    try {
        const status = await getQueueStatus();
        res.json(status);
    } catch (err) {
        console.error('Error fetching job status:', err);
        res.status(500).json({ error: 'Failed to fetch job status' });
    }
});

// --- Jobs detail: list active and recent jobs with video info (batch query) ---
app.get('/api/jobs', async (req, res) => {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 200);

        const [active, waiting, delayed, completed, failed] = await Promise.all([
            encodeQueue.getActive(),
            encodeQueue.getWaiting(),
            encodeQueue.getDelayed(),
            encodeQueue.getCompleted(),
            encodeQueue.getFailed(),
        ]);

        // Apply limit across all categories to bound memory usage
        const allJobs = [
            ...active.slice(0, limit),
            ...waiting.slice(0, limit),
            ...delayed.slice(0, limit),
            ...completed.slice(0, limit),
            ...failed.slice(0, limit),
        ];

        // Batch lookup: fetch all video details in a single query (avoids N+1)
        const videoIds = allJobs.map(j => j.data.videoId).filter(Boolean);
        const videos = await prisma.video.findMany({
            where: { id: { in: videoIds } },
            select: {
                id: true,
                filename: true,
                absolutePath: true,
                originalSizeBytes: true,
                compressedSizeBytes: true,
                status: true,
                width: true,
                height: true,
                videoCodec: true,
                libraryId: true,
                library: { select: { name: true } },
                matchedProfileId: true,
                lastEncodeOutput: true,
                encodeError: true,
            },
        });
        const videoMap = new Map(videos.map(v => [v.id, v]));

        // Build Sets for O(1) job state lookup
        const activeIds = new Set(active.map(j => j.id));
        const waitingIds = new Set(waiting.map(j => j.id));
        const delayedIds = new Set(delayed.map(j => j.id));
        const completedIds = new Set(completed.map(j => j.id));
        const failedIds = new Set(failed.map(j => j.id));

        const jobs = allJobs.map((job) => {
            const videoId = job.data.videoId;
            const v = videoMap.get(videoId);

            let state: string;
            if (activeIds.has(job.id)) state = 'active';
            else if (waitingIds.has(job.id)) state = 'waiting';
            else if (delayedIds.has(job.id)) state = 'delayed';
            else if (completedIds.has(job.id)) state = 'completed';
            else if (failedIds.has(job.id)) state = 'failed';
            else state = 'unknown';

            return {
                jobId: job.id,
                videoId,
                state,
                progress: job.progress || 0,
                timestamp: job.timestamp,
                processedOn: job.processedOn,
                finishedOn: job.finishedOn,
                failedReason: job.failedReason || null,
                video: v ? {
                    ...v,
                    originalSizeBytes: serializeBigInt(v.originalSizeBytes),
                    compressedSizeBytes: v.compressedSizeBytes ? serializeBigInt(v.compressedSizeBytes) : null,
                } : null,
            };
        });

        res.json({
            counts: {
                active: active.length,
                waiting: waiting.length,
                delayed: delayed.length,
                completed: completed.length,
                failed: failed.length,
            },
            jobs,
        });
    } catch (err) {
        console.error('Error fetching jobs:', err);
        res.status(500).json({ error: 'Failed to fetch jobs' });
    }
});

// Remove a single encode job (e.g. a failed or completed job) by its BullMQ job ID
app.delete('/api/jobs/:jobId', async (req, res) => {
    try {
        const { jobId } = req.params;
        await encodeQueue.remove(jobId);
        res.json({ success: true });
    } catch (err) {
        console.error('Error removing job:', err);
        res.status(500).json({ error: 'Failed to remove job' });
    }
});

// Clean up encode jobs by state (default: failed, up to 1000)
app.delete('/api/jobs', async (req, res) => {
    try {
        const rawState = (req.query.state as string) || 'failed';
        const stateMap: Record<string, 'completed' | 'failed' | 'wait'> = {
            failed: 'failed',
            completed: 'completed',
            waiting: 'wait',
        };
        const state = stateMap[rawState] || 'failed';
        const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 1000, 1), 5000);
        const removed = await encodeQueue.clean(0, limit, state);
        console.log(`[Jobs] Cleaned ${removed.length} ${state} jobs`);
        res.json({ removed: removed.length, state });
    } catch (err) {
        console.error('Error cleaning jobs:', err);
        res.status(500).json({ error: 'Failed to clean jobs' });
    }
});

// Explicit 404 for undefined /api routes (must be before the catch-all)
app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
});

const publicPath = path.resolve('/app/public');
app.use(express.static(publicPath));

app.get('*', (req, res) => {
    res.sendFile(path.join(publicPath, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`PEH Server listening on port ${PORT}`);
});