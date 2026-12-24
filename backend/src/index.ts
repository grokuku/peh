import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { z } from 'zod';
import { prisma } from './config/prisma';
import { setEncodeConcurrency, setEncodeRateLimit, enqueueSingleVideo, enqueueVideosForEncoding, encodeQueue, scanQueue, repairQueue, getQueueStatus, isEncodeJobActive, getEncodeJobState, checkScheduleWindow, reorderWaitingEncodeJobs, isEncodeSort, encodeSortOrderBy, getEncodeSort, setGlobalPaused } from './queue/engine';
import { restoreVideo } from './services/docker';
import { refreshLibraryWatcher, stopLibraryWatcher, syncWatchers } from './services/watcher';
import { getEncodeLogSnapshot, subscribeEncodeLog } from './services/encodeLog';
import { clearPouilleBackup } from './services/pouille';

import './queue/worker';
import './queue/repair';
import './queue/engine';

// BigInt serialization: convert to string for JSON responses to avoid precision loss
function serializeBigInt(obj: any): any {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'bigint') return obj.toString();
    if (obj instanceof Date) return obj.toISOString();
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

// --- Auto-rematch helpers (profils / bibliothèques) ---
// Champs de profil qui influencent le matching d'un fichier (une modification
// de l'un d'eux doit déclencher un rematch des bibliothèques qui l'utilisent).
const PROFILE_MATCHING_FIELDS = [
    'type',
    'minDuration',
    'maxDuration',
    'minResolution',
    'maxResolution',
    'minSize',
    'maxSize',
    'brBracket',
    'tagFilter',
    'maxGrowthRatio',
    'forceEncode',
] as const;

function didProfileMatchingChange(existing: Record<string, any>, patch: Record<string, any>): boolean {
    return PROFILE_MATCHING_FIELDS.some((field) => {
        if (patch[field] === undefined) return false;
        return (existing[field] ?? null) !== (patch[field] ?? null);
    });
}

/** Vrai si un job de rematch est déjà en attente ou en cours pour cette bibliothèque. */
async function hasPendingRematchJob(libraryId: string): Promise<boolean> {
    const [active, waiting] = await Promise.all([
        scanQueue.getActive(),
        scanQueue.getWaiting(),
    ]);
    return [...active, ...waiting].some(
        (job) => job.data?.libraryId === libraryId && job.data?.rematch === true,
    );
}

/**
 * Enfile un rematch (recalcul des profils sans parcours FS) pour une bibliothèque,
 * en évitant les doublons (job rematch déjà en attente/actif).
 */
async function queueRematchForLibrary(libraryId: string, libraryName: string, reason: string): Promise<boolean> {
    try {
        if (await hasPendingRematchJob(libraryId)) {
            console.log(`[Rematch] Already pending for library ${libraryName} (${libraryId}) — skip (${reason})`);
            return false;
        }
        await scanQueue.add('scan-library', { libraryId, rematch: true });
        console.log(`Auto-rematch queued for library ${libraryName} (${libraryId}) — ${reason}`);
        return true;
    } catch (err) {
        console.error(`[Rematch] Failed to queue auto-rematch for library ${libraryId}:`, err);
        return false;
    }
}

/** Enfile un rematch pour toutes les bibliothèques dont profileIds contient le profil. */
async function queueRematchForLibrariesUsingProfile(profileId: string, actionLabel: string): Promise<void> {
    try {
        const libraries = await prisma.library.findMany({
            select: { id: true, name: true, profileIds: true },
        });
        for (const library of libraries) {
            if (!parseProfileIds(library.profileIds).includes(profileId)) continue;
            await queueRematchForLibrary(library.id, library.name, `profile ${profileId} ${actionLabel}`);
        }
    } catch (err) {
        console.error(`[Rematch] Failed to find libraries using profile ${profileId}:`, err);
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
    watchFs: z.boolean().default(false),
    scanInterval: z.number().int().positive().default(60),
    profileIds: z.array(z.string()).default([]),
});

const libraryUpdateSchema = z.object({
    name: z.string().min(1).trim().optional(),
    path: z.string().min(1).trim().optional(),
    description: z.string().nullable().optional(),
    autoScan: z.boolean().optional(),
    watchFs: z.boolean().optional(),
    scanInterval: z.number().int().positive().optional(),
    profileIds: z.array(z.string()).optional(),
});

const settingsUpdateSchema = z.object({
    maxConcurrentJobs: z.number().int().min(1).max(16).optional(),
    maxJobsPerHour: z.number().int().min(0).max(1000).optional(),
    encodeSort: z.enum(['size_desc', 'size_asc', 'filename_asc', 'filename_desc', 'duration_desc', 'duration_asc', 'createdAt_desc', 'createdAt_asc']).optional(),
    paused: z.boolean().optional(),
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
            encodeSort: 'size_desc',
            paused: false,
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
        if (data.encodeSort !== undefined) {
            updateData.encodeSort = data.encodeSort;
        }
        if (data.paused !== undefined) {
            updateData.paused = data.paused;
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
        if (data.encodeSort !== undefined) {
            try {
                const reordered = await reorderWaitingEncodeJobs();
                if (reordered > 0) {
                    console.log(`[Settings] Encode sort updated → re-ordered ${reordered} waiting job(s)`);
                }
            } catch (err) {
                console.error('Error reordering encode queue:', err);
            }
        }
        if (data.paused !== undefined) {
            try {
                await setGlobalPaused(data.paused);
            } catch (err) {
                console.error('Error applying global pause state:', err);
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
        const existing = await prisma.compressionProfile.findUnique({ where: { id } });
        if (!existing) {
            res.status(404).json({ error: 'Profile not found' });
            return;
        }
        const profile = await prisma.compressionProfile.update({
            where: { id },
            data: parsed.data,
        });
        // Un changement de critères de matching impacte les bibliothèques qui utilisent ce profil.
        if (didProfileMatchingChange(existing, parsed.data)) {
            await queueRematchForLibrariesUsingProfile(id, 'changed');
        }
        res.json(profile);
    } catch (err) {
        console.error('Error updating profile:', err);
        res.status(500).json({ error: 'Failed to update profile' });
    }
});

app.delete('/api/profiles/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const existing = await prisma.compressionProfile.findUnique({ where: { id }, select: { id: true } });
        if (!existing) {
            res.status(404).json({ error: 'Profile not found' });
            return;
        }
        // Bibliothèques référencant ce profil : à recalculer après suppression.
        const libraries = await prisma.library.findMany({
            select: { id: true, name: true, profileIds: true },
        });
        const referencing = libraries.filter((lib) => parseProfileIds(lib.profileIds).includes(id));
        await prisma.compressionProfile.delete({ where: { id } });
        for (const library of referencing) {
            await queueRematchForLibrary(library.id, library.name, `profile ${id} deleted`);
        }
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
                _count: { select: { videos: { where: { isTrailer: false } } } }
            }
        });
        
        const sizes = await prisma.video.groupBy({
            by: ['libraryId'],
            where: { isTrailer: false },
            _sum: { originalSizeBytes: true }
        });
        const compressedSums = await prisma.video.groupBy({
            by: ['libraryId'],
            where: { compressedSizeBytes: { not: null }, isTrailer: false },
            _sum: { originalSizeBytes: true, compressedSizeBytes: true },
        });

        const parsedLibs = libs.map(l => {
            const libSizeInfo = sizes.find(s => s.libraryId === l.id);
            const libSize = libSizeInfo?._sum?.originalSizeBytes || 0n;
            const compInfo = compressedSums.find(s => s.libraryId === l.id);
            const origCompressed = compInfo?._sum?.originalSizeBytes || 0n;
            const compressedSize = compInfo?._sum?.compressedSizeBytes || 0n;
            const spaceSaved = origCompressed > compressedSize ? origCompressed - compressedSize : 0n;
            
            return {
                ...l,
                profileIds: parseProfileIds(l.profileIds),
                videoCount: l._count.videos,
                totalSize: serializeBigInt(libSize),
                compressedSize: serializeBigInt(compressedSize),
                spaceSaved: serializeBigInt(spaceSaved),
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
                watchFs: data.watchFs,
                scanInterval: data.scanInterval,
                profileIds: JSON.stringify(data.profileIds),
            }
        });
        refreshLibraryWatcher(lib.id).catch(() => {});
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
        const existing = await prisma.library.findUnique({ where: { id }, select: { profileIds: true } });
        const updateData: any = { ...data };
        if (data.profileIds !== undefined) {
            updateData.profileIds = JSON.stringify(data.profileIds);
        }
        if (data.description === null) {
            updateData.description = null;
        }
        const profilesChanged = data.profileIds !== undefined
            && JSON.stringify(parseProfileIds(existing?.profileIds ?? '[]')) !== JSON.stringify(data.profileIds);
        const lib = await prisma.library.update({
            where: { id },
            data: updateData,
        });
        refreshLibraryWatcher(id).catch(() => {});
        // Les profils assignés (ou leur ordre waterfall) ont changé : recalcul auto.
        if (profilesChanged) {
            await queueRematchForLibrary(id, lib.name, 'profiles changed');
        }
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
        stopLibraryWatcher(id);
        res.json({ success: true });
    } catch (err) {
        console.error('Error deleting library:', err);
        res.status(500).json({ error: 'Failed to delete library' });
    }
});

// --- Videos API ---

// Legacy generic endpoint (Limited to 100 to prevent crash)
// --- Global media search across all libraries ---
app.get('/api/videos/search', async (req, res) => {
    try {
        const q = String(req.query.q ?? '').trim();
        const page = Math.max(parseInt(req.query.page as string) || 1, 1);
        const rawLimit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 200);

        if (!q) {
            res.json({ data: [], total: 0, page, totalPages: 0, q });
            return;
        }

        const where = {
            isTrailer: false,
            OR: [
                { filename: { contains: q } },
                { seriesTitle: { contains: q } },
                { absolutePath: { contains: q } },
                { videoTags: { contains: q } },
            ],
        };
        const skip = (page - 1) * rawLimit;

        const [total, videos] = await prisma.$transaction([
            prisma.video.count({ where }),
            prisma.video.findMany({
                where,
                orderBy: { filename: 'asc' },
                skip,
                take: rawLimit,
                include: { library: { select: { id: true, name: true } } },
            }),
        ]);

        const profileIds = Array.from(new Set(videos.map(v => v.matchedProfileId).filter((id): id is string => !!id)));
        const profiles = profileIds.length
            ? await prisma.compressionProfile.findMany({
                where: { id: { in: profileIds } },
                select: { id: true, name: true },
            })
            : [];
        const profileMap = new Map(profiles.map(p => [p.id, p.name]));

        res.json({
            data: serializeBigInt(videos.map(v => ({
                id: v.id,
                filename: v.filename,
                absolutePath: v.absolutePath,
                libraryId: v.libraryId,
                libraryName: v.library?.name ?? null,
                status: v.status,
                originalSizeBytes: v.originalSizeBytes,
                compressedSizeBytes: v.compressedSizeBytes,
                duration: v.duration,
                width: v.width,
                height: v.height,
                bitrate: v.bitrate,
                videoCodec: v.videoCodec,
                videoTags: v.videoTags,
                seriesTitle: v.seriesTitle,
                matchReason: v.matchReason,
                bypassReason: v.bypassReason,
                encodeError: v.encodeError,
                matchedProfileId: v.matchedProfileId,
                profileName: v.matchedProfileId ? (profileMap.get(v.matchedProfileId) ?? null) : null,
            }))),
            total,
            page,
            totalPages: Math.ceil(total / rawLimit),
            q,
        });
    } catch (err) {
        console.error('Error searching videos:', err);
        res.status(500).json({ error: 'Failed to search videos' });
    }
});

// --- Video details (metadata + compression/error history for one video) ---
app.get('/api/videos/:id/details', async (req, res) => {
    try {
        const { id } = req.params;
        const video = await prisma.video.findUnique({
            where: { id },
            include: { library: { select: { id: true, name: true } } },
        });
        if (!video) {
            res.status(404).json({ error: 'Video not found' });
            return;
        }
        const profile = video.matchedProfileId
            ? await prisma.compressionProfile.findUnique({ where: { id: video.matchedProfileId } })
            : null;
        const [compressions, errors, jobState] = await Promise.all([
            prisma.compressionRecord.findMany({ where: { videoId: id }, orderBy: { createdAt: 'desc' }, take: 10 }),
            prisma.videoError.findMany({ where: { videoId: id }, orderBy: { createdAt: 'desc' }, take: 10 }),
            getEncodeJobState(id),
        ]);
        res.json(serializeBigInt({ video, profile, compressions, errors, jobState }));
    } catch (err) {
        console.error('Error fetching video details:', err);
        res.status(500).json({ error: 'Failed to fetch video details' });
    }
});

// --- Videos waiting to be compressed (sorted list; this sort defines the encode queue order) ---
app.get('/api/videos/to-compress', async (req, res) => {
    try {
        const page = Math.max(parseInt(req.query.page as string) || 1, 1);
        const rawLimit = Math.min(Math.max(parseInt(req.query.limit as string) || 100, 1), 500);
        const requestedSort = req.query.sort as string;
        const sort = isEncodeSort(requestedSort) ? requestedSort : await getEncodeSort();

        const where = { status: { in: ['SHOULD_COMPRESS', 'FORCE_COMPRESS'] }, isTrailer: false };
        const skip = (page - 1) * rawLimit;

        const [total, videos] = await prisma.$transaction([
            prisma.video.count({ where }),
            prisma.video.findMany({
                where,
                orderBy: encodeSortOrderBy(sort),
                skip,
                take: rawLimit,
                include: { library: { select: { id: true, name: true } } },
            }),
        ]);

        const profileIds = Array.from(new Set(videos.map(v => v.matchedProfileId).filter((id): id is string => !!id)));
        const profiles = profileIds.length
            ? await prisma.compressionProfile.findMany({
                where: { id: { in: profileIds } },
                select: { id: true, name: true, type: true },
            })
            : [];
        const profileMap = new Map(profiles.map(p => [p.id, p]));

        res.json({
            data: serializeBigInt(videos.map(v => ({
                ...v,
                profileName: v.matchedProfileId ? (profileMap.get(v.matchedProfileId)?.name ?? null) : null,
                profileType: v.matchedProfileId ? (profileMap.get(v.matchedProfileId)?.type ?? null) : null,
            }))),
            total,
            page,
            totalPages: Math.ceil(total / rawLimit),
            sort,
        });
    } catch (err) {
        console.error('Error fetching videos to compress:', err);
        res.status(500).json({ error: 'Failed to fetch videos to compress' });
    }
});

app.get('/api/videos', async (req, res) => {
    try {
        const videos = await prisma.video.findMany({ where: { isTrailer: false }, take: 100 });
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

        const where: any = { libraryId: id, isTrailer: false };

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
      where: { libraryId: id, isTrailer: false },
      select: { matchedProfileId: true },
    }),
    prisma.video.findMany({
      where: { libraryId: id, isTrailer: false, compressedSizeBytes: { not: null } },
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

// Retry a video in ERROR state — resets to UNTESTED and re-analyzes it via Pouille (targeted scan)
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
                matchReason: null,
            },
        });
        await scanQueue.add('scan-library', { libraryId: video.libraryId, videoIds: [id] });
        res.json({ success: true, status: 'UNTESTED', queued: 'scan' });
    } catch (err) {
        console.error('Error retrying video:', err);
        res.status(500).json({ error: 'Failed to retry video' });
    }
});

// --- Compression history ---
app.get('/api/history/compressions', async (req, res) => {
    try {
        const page = Math.max(parseInt(req.query.page as string) || 1, 1);
        const rawLimit = Math.min(Math.max(parseInt(req.query.limit as string) || 100, 1), 500);
        const skip = (page - 1) * rawLimit;
        const [total, records] = await prisma.$transaction([
            prisma.compressionRecord.count(),
            prisma.compressionRecord.findMany({ orderBy: { createdAt: 'desc' }, skip, take: rawLimit }),
        ]);
        res.json({ data: serializeBigInt(records), total, page, totalPages: Math.ceil(total / rawLimit) });
    } catch (err) {
        console.error('Error fetching compression history:', err);
        res.status(500).json({ error: 'Failed to fetch compression history' });
    }
});

// --- Error history ---
app.get('/api/history/errors', async (req, res) => {
    try {
        const page = Math.max(parseInt(req.query.page as string) || 1, 1);
        const rawLimit = Math.min(Math.max(parseInt(req.query.limit as string) || 100, 1), 500);
        const skip = (page - 1) * rawLimit;
        const context = req.query.context as string;
        const where = context && context !== 'all' ? { context } : {};
        const [total, errors] = await prisma.$transaction([
            prisma.videoError.count({ where }),
            prisma.videoError.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: rawLimit }),
        ]);
        res.json({ data: serializeBigInt(errors), total, page, totalPages: Math.ceil(total / rawLimit) });
    } catch (err) {
        console.error('Error fetching error history:', err);
        res.status(500).json({ error: 'Failed to fetch error history' });
    }
});

const errorRetrySchema = z.object({ ids: z.array(z.string()).min(1) });

// Retry selected error history entries (bulk)
app.post('/api/errors/retry', async (req, res) => {
    const parsed = errorRetrySchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
        return;
    }
    try {
        const errors = await prisma.videoError.findMany({ where: { id: { in: parsed.data.ids } } });
        const videoIds = Array.from(new Set(errors.map(e => e.videoId).filter((id): id is string => !!id)));
        const videos = videoIds.length
            ? await prisma.video.findMany({ where: { id: { in: videoIds } } })
            : [];

        let retried = 0;
        let enqueued = 0;
        let skipped = errors.filter(e => !e.videoId).length;
        const rescanByLibrary = new Map<string, string[]>();

        for (const video of videos) {
            if (video.status !== 'ERROR') {
                skipped++;
                continue;
            }
            const latestError = errors
                .filter(e => e.videoId === video.id)
                .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];

            if (latestError?.context === 'ENCODE' && video.matchedProfileId) {
                await prisma.video.update({
                    where: { id: video.id },
                    data: { status: 'SHOULD_COMPRESS', encodeError: null },
                });
                try {
                    await enqueueSingleVideo(video.id);
                    enqueued++;
                    retried++;
                } catch (err) {
                    console.error(`Error enqueuing retried video ${video.id}:`, err);
                    skipped++;
                }
            } else {
                await prisma.video.update({
                    where: { id: video.id },
                    data: { status: 'UNTESTED', encodeError: null, matchedProfileId: null, matchReason: null },
                });
                const list = rescanByLibrary.get(video.libraryId) ?? [];
                list.push(video.id);
                rescanByLibrary.set(video.libraryId, list);
                retried++;
            }
        }

        for (const [libraryId, ids] of rescanByLibrary) {
            await scanQueue.add('scan-library', { libraryId, videoIds: ids });
            enqueued += ids.length;
        }

        if (errors.length > 0) {
            await prisma.videoError.updateMany({
                where: { id: { in: errors.map(e => e.id) } },
                data: { resolvedAt: new Date() },
            });
        }

        res.json({ retried, enqueued, skipped });
    } catch (err) {
        console.error('Error retrying errors:', err);
        res.status(500).json({ error: 'Failed to retry errors' });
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
            where: { isTrailer: false },
            _count: { id: true }
        });

        const sizeAgg = await prisma.video.aggregate({
            where: { isTrailer: false },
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
                compressedSizeBytes: { not: null },
                isTrailer: false,
            }
        });

        const stats = {
            total: 0,
            UNTESTED: 0,
            SIZE_OK: 0,
            NO_PROFILE: 0,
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
            where: { isTrailer: false },
            _count: { id: true }
        });

        const result: Record<string, any> = {};
        const libraries = await prisma.library.findMany({ select: { id: true } });
        for (const lib of libraries) {
            result[lib.id] = {
                total: 0,
                UNTESTED: 0,
                SIZE_OK: 0,
                NO_PROFILE: 0,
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
            where: { libraryId: id, isTrailer: false },
            _count: { id: true }
        });

        const sizeAgg = await prisma.video.aggregate({
            where: { libraryId: id, isTrailer: false },
            _sum: { originalSizeBytes: true }
        });

        const compressedAgg = await prisma.video.aggregate({
            where: { libraryId: id, compressedSizeBytes: { not: null }, isTrailer: false },
            _sum: { originalSizeBytes: true, compressedSizeBytes: true },
        });
        const origCompressed = compressedAgg._sum.originalSizeBytes || 0n;
        const compressedSize = compressedAgg._sum.compressedSizeBytes || 0n;
        const spaceSaved = origCompressed > compressedSize ? origCompressed - compressedSize : 0n;

        const stats = {
            total: 0,
            UNTESTED: 0,
            SIZE_OK: 0,
            NO_PROFILE: 0,
            SHOULD_COMPRESS: 0,
            COMPRESSING: 0,
            BYPASSED: 0,
            FORCE_COMPRESS: 0,
            ERROR: 0,
            totalSize: sizeAgg._sum.originalSizeBytes ? Number(sizeAgg._sum.originalSizeBytes) : 0,
            compressedSize: Number(compressedSize),
            spaceSaved: Number(spaceSaved),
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

// Re-run profile detection for a library via Pouille dryruns (queued scan, no FS walk)
app.post('/api/libraries/:id/match', async (req, res) => {
    const { id } = req.params;
    try {
        const library = await prisma.library.findUnique({ where: { id } });
        if (!library) {
            res.status(404).json({ error: 'Library not found' });
            return;
        }
        await scanQueue.add('scan-library', { libraryId: id, rematch: true });
        res.json({ status: 'queued', message: 'Rematch queued' });
    } catch (err) {
        console.error(`Error queuing rematch for library ${id}:`, err);
        res.status(500).json({ error: 'Failed to queue rematch' });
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

// --- Live encode output (Server-Sent Events) ---
app.get('/api/encode/:videoId/stream', (req, res) => {
    const { videoId } = req.params;
    const snap = getEncodeLogSnapshot(videoId);
    if (!snap) {
        res.status(404).json({ error: 'Aucun log en direct pour cette vidéo' });
        return;
    }

    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');

    if (snap.text) {
        res.write(`event: log\ndata: ${JSON.stringify(snap.text)}\n\n`);
    }
    if (snap.done) {
        res.write(`event: done\ndata: ${JSON.stringify({ status: snap.status })}\n\n`);
        res.end();
        return;
    }

    let closed = false;
    const unsubscribe = subscribeEncodeLog(videoId, (ev) => {
        if (closed) return;
        if (ev.type === 'log') {
            res.write(`event: log\ndata: ${JSON.stringify(ev.text)}\n\n`);
        } else if (ev.type === 'status') {
            res.write(`event: status\ndata: ${JSON.stringify(ev.text)}\n\n`);
        } else if (ev.type === 'done') {
            res.write(`event: done\ndata: ${JSON.stringify({ status: ev.status })}\n\n`);
            res.end();
        }
    });

    const heartbeat = setInterval(() => {
        if (!closed) res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
    });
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

// --- Maintenance: integrity problems list & repair (mkvmerge via Pouille container) ---
app.get('/api/integrity/problems', async (req, res) => {
    try {
        const errors = await prisma.videoError.findMany({
            where: { context: 'INTEGRITY', resolvedAt: null },
            orderBy: { createdAt: 'desc' },
        });
        const seen = new Set<string>();
        const latest: typeof errors = [];
        for (const e of errors) {
            const key = e.videoId ?? e.absolutePath ?? e.id;
            if (seen.has(key)) continue;
            seen.add(key);
            latest.push(e);
        }
        const videoIds = latest.map(e => e.videoId).filter((id): id is string => !!id);
        const videos = videoIds.length
            ? await prisma.video.findMany({
                where: { id: { in: videoIds } },
                select: { id: true, status: true, originalSizeBytes: true, compressedSizeBytes: true, duration: true, width: true, height: true },
            })
            : [];
        const videoMap = new Map(videos.map(v => [v.id, v]));

        const [active, waiting] = await Promise.all([repairQueue.getActive(), repairQueue.getWaiting()]);
        const repairing = [...active, ...waiting]
            .map(j => j.data?.videoId)
            .filter((id): id is string => typeof id === 'string');

        res.json(serializeBigInt({
            data: latest.map(e => ({
                ...e,
                video: e.videoId ? (videoMap.get(e.videoId) ?? null) : null,
            })),
            repairing,
        }));
    } catch (err) {
        console.error('Error fetching integrity problems:', err);
        res.status(500).json({ error: 'Failed to fetch integrity problems' });
    }
});

const integrityRepairSchema = z.object({ videoIds: z.array(z.string()).min(1) });

// Supprimer du disque + de la base les vidéos à problème (pour re-téléchargement)
app.post('/api/integrity/delete', async (req, res) => {
    const parsed = integrityRepairSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
        return;
    }
    try {
        const ids = Array.from(new Set(parsed.data.videoIds));
        const videos = await prisma.video.findMany({ where: { id: { in: ids } } });
        let deleted = 0;
        let filesDeleted = 0;
        let skipped = 0;

        for (const video of videos) {
            if (await isEncodeJobActive(video.id)) {
                skipped++;
                continue;
            }
            await encodeQueue.remove(`encode-${video.id}`).catch(() => {});
            await repairQueue.remove(`repair-${video.id}`).catch(() => {});

            try {
                await fs.promises.unlink(video.absolutePath);
                filesDeleted++;
            } catch (err: any) {
                if (err?.code !== 'ENOENT') {
                    console.error(`Error deleting file ${video.absolutePath}:`, err);
                }
            }

            await prisma.videoError.updateMany({
                where: {
                    context: 'INTEGRITY',
                    resolvedAt: null,
                    OR: [{ videoId: video.id }, { absolutePath: video.absolutePath }],
                },
                data: { resolvedAt: new Date() },
            }).catch(() => {});

            await prisma.video.delete({ where: { id: video.id } });
            deleted++;
        }

        res.json({ deleted, filesDeleted, skipped });
    } catch (err) {
        console.error('Error deleting problem videos:', err);
        res.status(500).json({ error: 'Failed to delete problem videos' });
    }
});

app.post('/api/integrity/repair', async (req, res) => {
    const parsed = integrityRepairSchema.safeParse(req.body);
    if (!parsed.success) {
        res.status(400).json({ error: 'Validation failed', details: parsed.error.errors });
        return;
    }
    try {
        const ids = Array.from(new Set(parsed.data.videoIds));
        const errors = await prisma.videoError.findMany({
            where: { context: 'INTEGRITY', resolvedAt: null, videoId: { in: ids } },
            orderBy: { createdAt: 'desc' },
        });
        const errorByVideo = new Map<string, typeof errors[number]>();
        for (const e of errors) {
            if (e.videoId && !errorByVideo.has(e.videoId)) errorByVideo.set(e.videoId, e);
        }
        const videos = await prisma.video.findMany({
            where: { id: { in: ids } },
            include: { library: { select: { id: true, name: true } } },
        });

        let queued = 0;
        let skipped = 0;
        for (const video of videos) {
            const err = errorByVideo.get(video.id);
            const absolutePath = err?.absolutePath || video.absolutePath;
            if (!absolutePath) { skipped++; continue; }
            const jobId = `repair-${video.id}`;
            const existing = await repairQueue.getJob(jobId);
            if (existing) {
                const st = await existing.getState();
                if (st === 'waiting' || st === 'active' || st === 'delayed') { skipped++; continue; }
                await repairQueue.remove(jobId).catch(() => {});
            }
            await repairQueue.add('repair-video', {
                videoId: video.id,
                absolutePath,
                filename: video.filename,
                libraryId: video.libraryId,
                libraryName: video.library?.name ?? null,
            }, { jobId });
            queued++;
        }

        res.json({ queued, skipped });
    } catch (err) {
        console.error('Error queuing repair:', err);
        res.status(500).json({ error: 'Failed to queue repair' });
    }
});

// --- Maintenance: vider le dossier de backup Pouille (/mnt/backup + backupDir absolus /mnt/…) ---
app.post('/api/admin/clear-backup', async (req, res) => {
    try {
        const activeEncode = await encodeQueue.getActiveCount();
        if (activeEncode > 0) {
            res.status(409).json({ error: 'Impossible de vider le backup pendant un encodage en cours' });
            return;
        }

        const profiles = await prisma.compressionProfile.findMany({ select: { backupDir: true } });
        const dirs = new Set<string>(['/mnt/backup']);
        for (const p of profiles) {
            const d = p.backupDir?.trim();
            if (d && /^\/mnt\/[A-Za-z0-9._/-]+$/.test(d) && !d.includes('..')) dirs.add(d);
        }

        const result = await clearPouilleBackup(Array.from(dirs));
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('Error clearing Pouille backup:', err);
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clear backup' });
    }
});

// --- Maintenance: reset video data (keeps libraries, profiles and settings) ---
app.post('/api/admin/reset', async (req, res) => {
    try {
        const [activeEncode, activeScan, activeRepair] = await Promise.all([
            encodeQueue.getActiveCount(),
            scanQueue.getActiveCount(),
            repairQueue.getActiveCount(),
        ]);
        if (activeEncode > 0 || activeScan > 0 || activeRepair > 0) {
            res.status(409).json({ error: 'Impossible de réinitialiser pendant un encodage, un scan ou une réparation en cours' });
            return;
        }

        // Clear BullMQ encode + scan + repair queues (waiting, delayed, completed, failed)
        try {
            await encodeQueue.obliterate({ force: true });
        } catch (err) {
            console.warn('[Reset] encodeQueue obliterate failed:', err);
        }
        try {
            await scanQueue.obliterate({ force: true });
        } catch (err) {
            console.warn('[Reset] scanQueue obliterate failed:', err);
        }
        try {
            await repairQueue.obliterate({ force: true });
        } catch (err) {
            console.warn('[Reset] repairQueue obliterate failed:', err);
        }

        const [compressions, errors, videos] = await prisma.$transaction([
            prisma.compressionRecord.deleteMany({}),
            prisma.videoError.deleteMany({}),
            prisma.video.deleteMany({}),
        ]);
        await prisma.library.updateMany({ data: { lastScan: null } });

        res.json({
            success: true,
            deleted: {
                videos: videos.count,
                compressions: compressions.count,
                errors: errors.count,
            },
        });
    } catch (err) {
        console.error('Error resetting video data:', err);
        res.status(500).json({ error: 'Failed to reset video data' });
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

async function hideExistingTrailers(): Promise<void> {
    try {
        const updated = await prisma.video.updateMany({
            where: {
                OR: [
                    { bypassReason: { startsWith: 'Bande-annonce' } },
                    { filename: { contains: 'trailer' } },
                    { filename: { contains: 'sample' } },
                ],
            },
            data: { isTrailer: true },
        });
        const trailers = await prisma.video.findMany({ where: { isTrailer: true }, select: { id: true } });
        const ids = trailers.map(t => t.id);
        if (ids.length > 0) {
            await prisma.videoError.deleteMany({ where: { videoId: { in: ids } } }).catch(() => {});
        }
        if (updated.count > 0) {
            console.log(`[Startup] Hidden ${updated.count} existing trailer video(s)`);
        }
    } catch (err) {
        console.error('[Startup] Failed to hide existing trailers:', err);
    }
}

/**
 * Migration de démarrage : les lignes jamais compressées restées `SIZE_OK`
 * (ancien sens « aucun profil ne correspond ») passent en `NO_PROFILE`.
 * `SIZE_OK` reste réservé aux fichiers déjà traités par Pouille et conformes.
 */
async function migrateLegacySizeOkToNoProfile(): Promise<void> {
    try {
        const updated = await prisma.video.updateMany({
            where: { status: 'SIZE_OK', compressedSizeBytes: null, isTrailer: false },
            data: { status: 'NO_PROFILE' },
        });
        if (updated.count > 0) {
            console.log(`[Startup] Migrated ${updated.count} never-compressed SIZE_OK video(s) to NO_PROFILE`);
        }
    } catch (err) {
        console.error('[Startup] Failed to migrate SIZE_OK videos to NO_PROFILE:', err);
    }
}

app.listen(PORT, () => {
    console.log(`PEH Server listening on port ${PORT}`);
    // Start FS watchers for libraries with watchFs enabled (give Prisma/Redis a moment)
    setTimeout(() => {
        syncWatchers().catch(() => {});
        hideExistingTrailers()
            .then(() => migrateLegacySizeOkToNoProfile())
            .catch(() => {});
    }, 3000);
});