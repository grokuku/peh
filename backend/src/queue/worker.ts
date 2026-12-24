import { Worker, Job } from 'bullmq';
import { prisma } from '../config/prisma';
import fs from 'fs/promises';
import path from 'path';
import { runScanDryRun, cleanPouilleOutput, PouilleDryRun, PouilleMetadata } from '../services/pouille';
import {
    parseProfileIds,
    getOrderedProfiles,
    evaluateHouseCriteria,
    evaluateProcessedVideo,
} from '../services/matcher';
import { recordVideoError } from '../services/history';

const SUPPORTED_EXTENSIONS = ['.mkv', '.mp4', '.mov', '.avi', '.m2ts'];
const TRAILER_MAX_DURATION = 480; // 8 minutes (seconds)

/**
 * Detect trailers by filename (e.g. "movie-trailer.mp4", "official_trailer.mkv", "sample.mkv").
 */
function isTrailerByFilename(filename: string): boolean {
    const lower = filename.toLowerCase();
    return lower.includes('trailer') || lower.includes('sample');
}

async function walkDir(dir: string): Promise<string[]> {
    let results: string[] = [];
    const list = await fs.readdir(dir, { withFileTypes: true });

    for (const file of list) {
        const filePath = path.join(dir, file.name);
        if (file.isDirectory()) {
            results = results.concat(await walkDir(filePath));
        } else {
            const ext = path.extname(file.name).toLowerCase();
            if (SUPPORTED_EXTENSIONS.includes(ext)) {
                results.push(filePath);
            }
        }
    }
    return results;
}

class ScanFailure extends Error {
    details: string;
    constructor(message: string, details = '') {
        super(message);
        this.name = 'ScanFailure';
        this.details = details;
    }
}

/**
 * Échec de scan à partir d'un dryrun inexploitable (ni métadonnées ni statut
 * « déjà encodé »).
 * - timeout → message explicite (fichier volumineux / partage lent) au lieu
 *   du générique « Réponse Pouille illisible » ;
 * - sinon message Pouille exact (Error: … / Failed) ou générique.
 * Les détails portent la FIN nettoyée de la sortie brute (spinners TTY
 * retirés) pour que la page /errors montre la vraie sortie de Pouille.
 */
function scanFailureFromDryRun(dry: PouilleDryRun): ScanFailure {
    const details = cleanPouilleOutput(dry.rawOutput, 12000);
    if (dry.fatalError) return new ScanFailure(dry.fatalError, details);
    if (dry.timedOut) {
        const secs = Math.round((dry.timeoutMs ?? 0) / 1000);
        return new ScanFailure(
            `Dryrun Pouille trop long (timeout ${secs > 0 ? secs : '?'} s) — fichier volumineux ou partage lent`,
            details,
        );
    }
    return new ScanFailure(
        'Réponse Pouille illisible (aucune métadonnée ni statut déjà-encodé)',
        details,
    );
}

type OrderedProfile = Awaited<ReturnType<typeof getOrderedProfiles>>[number];

interface ExistingVideoRow {
    id: string;
    absolutePath: string;
    originalSizeBytes: bigint;
    compressedSizeBytes: bigint | null;
    lastModified: Date;
    duration: number | null;
    width: number | null;
    height: number | null;
    bitrate: bigint | null;
    videoCodec: string | null;
    videoTags: string | null;
    seriesTitle: string | null;
    status: string;
    bypassReason: string | null;
    isTrailer: boolean;
}

interface AnalyzeParams {
    filePath: string;
    stat: { size: number; mtime: Date };
    existing: ExistingVideoRow | null;
    library: { id: string; name: string };
    profiles: OrderedProfile[];
}

interface AnalyzeOutcome {
    status: string;
    matched: boolean;
}

async function persistVideo(existing: ExistingVideoRow | null, data: any): Promise<string> {
    if (existing) {
        await prisma.video.update({ where: { id: existing.id }, data });
        return existing.id;
    }
    const created = await prisma.video.create({ data });
    return created.id;
}

async function clearVideoErrors(videoId: string): Promise<void> {
    try {
        await prisma.videoError.deleteMany({ where: { videoId } });
    } catch {
        // ignore
    }
}

/**
 * Analyze a single file via Pouille Encoder (`encode --dryrun`) and persist
 * the resulting metadata / status / match reason.
 *
 * - Fresh file: one dryrun gets metadata + filter verdict for profile #1;
 *   further profiles only trigger another dryrun when they carry Pouille
 *   filters (br-bracket / tag-filter / max-growth-ratio).
 * - Already-encoded file: dryrun skips before probing; sizes come from its
 *   From/To lines. If metadata is missing (new video), one forced dryrun probes it.
 */
async function analyzeFile({ filePath, stat, existing, library, profiles }: AnalyzeParams): Promise<AnalyzeOutcome> {
    const basename = path.basename(filePath);
    const statsSize = BigInt(stat.size);
    const firstProfile = profiles[0] ?? null;

    // Bande-annonce / sample par nom de fichier : inutile d'appeler Pouille
    // (et ça évite des erreurs d'analyse sur ces petits fichiers).
    if (isTrailerByFilename(basename)) {
        const trailerData: any = {
            filename: basename,
            absolutePath: filePath,
            lastModified: stat.mtime,
            libraryId: library.id,
            originalSizeBytes: statsSize,
            compressedSizeBytes: null,
            duration: existing?.duration ?? null,
            width: existing?.width ?? null,
            height: existing?.height ?? null,
            bitrate: existing?.bitrate ?? null,
            videoCodec: existing?.videoCodec ?? null,
            videoTags: existing?.videoTags ?? null,
            seriesTitle: existing?.seriesTitle ?? null,
            status: 'BYPASSED',
            isTrailer: true,
            bypassReason: 'Bande-annonce (nom de fichier)',
            matchedProfileId: null,
            matchReason: null,
            encodeError: null,
            lastEncodeOutput: null,
        };
        const trailerId = await persistVideo(existing, trailerData);
        await clearVideoErrors(trailerId);
        return { status: 'BYPASSED', matched: false };
    }

    // Bypass manuel (override utilisateur) : un rescan (même forcé) ne doit ni
    // l'écraser ni relancer de dryrun. Les trailers (raison « Bande-annonce… »
    // ou isTrailer) restent, eux, gérés par la détection ci-dessus/ci-dessous.
    if (existing
        && existing.status === 'BYPASSED'
        && !existing.isTrailer
        && !(existing.bypassReason ?? '').startsWith('Bande-annonce')) {
        await prisma.video.update({
            where: { id: existing.id },
            data: {
                filename: basename,
                absolutePath: filePath,
                lastModified: stat.mtime,
                originalSizeBytes: statsSize,
                status: 'BYPASSED',
                isTrailer: false,
                // bypassReason (et matchedProfileId/matchReason) conservés tels quels
            },
        });
        return { status: 'BYPASSED', matched: false };
    }

    const dry: PouilleDryRun = await runScanDryRun(filePath, firstProfile);

    if (dry.fatalError || (!dry.metadataPresent && !dry.alreadyEncoded)) {
        throw scanFailureFromDryRun(dry);
    }

    let meta: PouilleMetadata = dry.metadata;
    let metadataPresent = dry.metadataPresent;

    if (dry.alreadyEncoded && !metadataPresent && (!existing || existing.duration == null)) {
        try {
            const forced = await runScanDryRun(filePath, null, { forceEncode: true });
            if (forced.metadataPresent) {
                meta = forced.metadata;
                metadataPresent = true;
            }
        } catch {
            // Metadata stays unknown — sizes are still recorded from From/To.
        }
    }

    const videoData: any = {
        filename: basename,
        absolutePath: filePath,
        lastModified: stat.mtime,
        libraryId: library.id,
        duration: meta.duration ?? existing?.duration ?? null,
        width: meta.width ?? existing?.width ?? null,
        height: meta.height ?? existing?.height ?? null,
        bitrate: meta.bitrate ?? existing?.bitrate ?? null,
        videoCodec: meta.videoCodec ?? existing?.videoCodec ?? null,
        videoTags: meta.tags ?? existing?.videoTags ?? null,
        seriesTitle: meta.title ?? existing?.seriesTitle ?? null,
        encodeError: null,
        lastEncodeOutput: null,
        bypassReason: null,
        isTrailer: false,
        matchReason: null,
        matchedProfileId: null,
    };

    // ── Already processed by Pouille ────────────────────────────────────────
    if (dry.alreadyEncoded) {
        videoData.originalSizeBytes = dry.fromBytes && dry.fromBytes > 0n
            ? dry.fromBytes
            : (existing?.originalSizeBytes ?? statsSize);
        videoData.compressedSizeBytes = dry.toBytes && dry.toBytes > 0n
            ? dry.toBytes
            : (existing?.compressedSizeBytes ?? statsSize);

        const trailerByFilename = isTrailerByFilename(basename);
        const trailerByDuration = videoData.duration != null && videoData.duration < TRAILER_MAX_DURATION;
        if (trailerByFilename || trailerByDuration) {
            videoData.status = 'BYPASSED';
            videoData.isTrailer = true;
            videoData.bypassReason = trailerByFilename ? 'Bande-annonce (nom de fichier)' : 'Bande-annonce (durée < 8 min)';
            videoData.compressedSizeBytes = null;
        } else {
            const retry = evaluateProcessedVideo(videoData, profiles);
            if (retry) {
                videoData.status = 'SHOULD_COMPRESS';
                videoData.matchedProfileId = retry.profileId;
                videoData.matchReason = retry.reason;
            } else {
                videoData.status = 'SIZE_OK';
            }
        }

        const processedId = await persistVideo(existing, videoData);
        if (videoData.isTrailer) await clearVideoErrors(processedId);
        return { status: videoData.status, matched: videoData.status === 'SHOULD_COMPRESS' };
    }

    // ── Fresh file ──────────────────────────────────────────────────────────
    videoData.originalSizeBytes = statsSize;
    videoData.compressedSizeBytes = null;

    if (isTrailerByFilename(basename)) {
        videoData.status = 'BYPASSED';
        videoData.isTrailer = true;
        videoData.bypassReason = 'Bande-annonce (nom de fichier)';
    } else if (videoData.duration != null && videoData.duration < TRAILER_MAX_DURATION) {
        videoData.status = 'BYPASSED';
        videoData.isTrailer = true;
        videoData.bypassReason = 'Bande-annonce (durée < 8 min)';
    } else {
        let matchedProfile: OrderedProfile | null = null;
        let matchReason: string | null = null;

        for (const profile of profiles) {
            if (profile.forceEncode) {
                matchedProfile = profile;
                matchReason = `Profil « ${profile.name} » : encodage forcé (forceEncode)`;
                break;
            }

            const house = evaluateHouseCriteria(videoData, profile);
            if (!house.matches) continue;

            // Filter verdict: profile #1 uses the dryrun already done above;
            // other profiles only need a new dryrun when they carry Pouille filters.
            let verdict: PouilleDryRun | null = null;
            if (firstProfile && profile.id === firstProfile.id) {
                verdict = dry;
            } else if (profile.brBracket || profile.tagFilter || profile.maxGrowthRatio != null) {
                const res = await runScanDryRun(filePath, profile);
                // Seule une erreur Pouille explicite remonte.
                if (res.fatalError) throw scanFailureFromDryRun(res);
                // Verdict de filtre inconnu (sortie sans section exploitable :
                // timeout, argument refusé, sortie tronquée…) : on ne peut pas
                // conclure que les filtres passent, donc le profil n'est PAS
                // retenu (fail-closed) — mais le fichier reste valide : ses
                // métadonnées viennent déjà de la 1ère dryrun. Ne JAMAIS
                // transformer ça en ERROR de scan (régression : toute la
                // bibliothèque passait en ERROR).
                if (!res.metadataPresent && !res.alreadyEncoded) {
                    const secs = Math.round((res.timeoutMs ?? 0) / 1000);
                    console.warn(
                        `[Worker] Profil « ${profile.name} » non évaluable pour ${filePath}`
                        + (res.timedOut ? ` (dryrun interrompue après ${secs > 0 ? secs : '?'} s)` : '')
                        + ` — profil ignoré : ${cleanPouilleOutput(res.rawOutput, 300).replace(/\s*\n\s*/g, ' | ')}`,
                    );
                    continue;
                }
                verdict = res;
            }

            const filtersPassed = verdict ? verdict.filtersPassed : true;
            if (!filtersPassed) continue;

            matchedProfile = profile;
            const reasons = [...house.reasons];
            if (verdict) reasons.push(...verdict.passedReasons);
            matchReason = `Profil « ${profile.name} » : ${reasons.join(' · ') || 'critères satisfaits'}`;
            break;
        }

        if (matchedProfile) {
            videoData.status = 'SHOULD_COMPRESS';
            videoData.matchedProfileId = matchedProfile.id;
            videoData.matchReason = matchReason;
        } else {
            // Fichier neuf qu'aucun profil ne cible. « SIZE_OK » reste réservé
            // aux fichiers déjà traités par Pouille et conformes.
            videoData.status = 'NO_PROFILE';
        }
    }

    const freshId = await persistVideo(existing, videoData);
    if (videoData.isTrailer) await clearVideoErrors(freshId);
    return { status: videoData.status, matched: videoData.status === 'SHOULD_COMPRESS' };
}

async function runScan(job: Job) {
    const { libraryId, force = false } = job.data;
    const targetVideoIds: string[] | undefined = Array.isArray(job.data.videoIds) && job.data.videoIds.length > 0
        ? job.data.videoIds
        : undefined;
    const targetPaths: string[] | undefined = Array.isArray(job.data.paths) && job.data.paths.length > 0
        ? job.data.paths
        : undefined;
    const rematch = !!job.data.rematch;
    const targeted = !!targetVideoIds || !!targetPaths || rematch;
    const modeLabel = targetPaths ? `PATHS ${targetPaths.length}` : targetVideoIds ? `TARGETED ${targetVideoIds.length}` : rematch ? 'REMATCH' : '';
    console.log(`[Worker] Starting scan for library ID: ${libraryId}${force ? ' (FORCE)' : ''}${modeLabel ? ` (${modeLabel})` : ''}`);

    const library = await prisma.library.findUnique({ where: { id: libraryId } });
    if (!library) throw new Error(`Library with id ${libraryId} not found`);

    const profiles = await getOrderedProfiles(parseProfileIds(library.profileIds));

    const videoSelect = {
        id: true,
        absolutePath: true,
        originalSizeBytes: true,
        compressedSizeBytes: true,
        lastModified: true,
        duration: true,
        width: true,
        height: true,
        bitrate: true,
        videoCodec: true,
        videoTags: true,
        seriesTitle: true,
        status: true,
        bypassReason: true,
        isTrailer: true,
    } as const;

    let existingVideos;
    if (targetPaths) {
        existingVideos = await prisma.video.findMany({ where: { libraryId: library.id, absolutePath: { in: targetPaths } }, select: videoSelect });
    } else if (rematch) {
        existingVideos = await prisma.video.findMany({
            where: {
                libraryId: library.id,
                status: { in: ['UNTESTED', 'SHOULD_COMPRESS', 'SIZE_OK', 'NO_PROFILE'] },
            },
            select: videoSelect,
        });
    } else if (targetVideoIds) {
        existingVideos = await prisma.video.findMany({ where: { libraryId: library.id, id: { in: targetVideoIds } }, select: videoSelect });
    } else {
        existingVideos = await prisma.video.findMany({ where: { libraryId: library.id }, select: videoSelect });
    }
    const existingMap = new Map(existingVideos.map(v => [v.absolutePath, v]));

    let videoFiles: string[];
    if (targetPaths) {
        videoFiles = targetPaths;
    } else if (targetVideoIds || rematch) {
        videoFiles = existingVideos.map(v => v.absolutePath);
    } else {
        videoFiles = await walkDir(library.path);
    }
    const totalFiles = videoFiles.length;
    console.log(`[Worker] ${targeted ? `${totalFiles} targeted file(s)` : `Found ${totalFiles} video files`} (${existingMap.size} already known).`);
    await job.updateProgress(5);

    let newCount = 0;
    let updatedCount = 0;
    let matchedCount = 0;
    let errorCount = 0;
    let lastProgressReport = 5;

    for (let i = 0; i < totalFiles; i++) {
        const filePath = videoFiles[i];

        const progressPct = 5 + Math.round(((i + 1) / Math.max(totalFiles, 1)) * 90);
        if (progressPct >= lastProgressReport + 5 || (i + 1) % 100 === 0) {
            if (progressPct !== lastProgressReport) {
                await job.updateProgress(progressPct);
                lastProgressReport = progressPct;
            }
        }

        let stats;
        try {
            stats = await fs.stat(filePath);
        } catch (err: any) {
            if (err.code === 'ENOENT') {
                // File removed on disk detected by the FS watcher: drop the stale DB row
                if (targetPaths) {
                    const stale = existingMap.get(filePath);
                    if (stale) {
                        try {
                            await prisma.video.delete({ where: { id: stale.id } });
                            console.log(`[Worker] Removed deleted file from DB: ${filePath}`);
                        } catch (delErr) {
                            console.error(`[Worker] Failed to remove stale video ${stale.id}:`, delErr);
                        }
                    }
                }
                continue;
            }
            console.error(`[Worker] Cannot stat ${filePath}:`, err);
            continue;
        }

        const existing = existingMap.get(filePath) ?? null;

        if (existing && !targeted) {
            const referenceSize = existing.compressedSizeBytes ?? existing.originalSizeBytes;
            const sizeChanged = BigInt(stats.size) !== referenceSize;
            const mtimeChanged = existing.lastModified
                ? stats.mtime.getTime() > existing.lastModified.getTime() + 1000
                : false;
            if (!force && !sizeChanged && !mtimeChanged) {
                continue;
            }
        }

        try {
            const outcome = await analyzeFile({
                filePath,
                stat: stats,
                existing: existing as ExistingVideoRow | null,
                library: { id: library.id, name: library.name },
                profiles,
            });
            if (existing) updatedCount++;
            else newCount++;
            if (outcome.matched) matchedCount++;
            console.log(`[Worker] Analyzed: ${filePath} → ${outcome.status}`);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const details = err instanceof ScanFailure ? err.details : '';
            console.error(`[Worker] Scan failed for ${filePath}:`, message);
            errorCount++;

            try {
                let videoId = existing?.id ?? null;
                if (existing) {
                    await prisma.video.update({
                        where: { id: existing.id },
                        data: { status: 'ERROR', encodeError: message.slice(0, 5000), matchReason: null },
                    });
                } else {
                    const created = await prisma.video.create({
                        data: {
                            filename: path.basename(filePath),
                            absolutePath: filePath,
                            lastModified: stats.mtime,
                            originalSizeBytes: BigInt(stats.size),
                            status: 'ERROR',
                            encodeError: message.slice(0, 5000),
                            libraryId: library.id,
                        },
                    });
                    videoId = created.id;
                    newCount++;
                }
                await recordVideoError({
                    videoId,
                    filename: path.basename(filePath),
                    absolutePath: filePath,
                    libraryId: library.id,
                    libraryName: library.name,
                    context: 'SCAN',
                    message,
                    details,
                });
            } catch (recordErr) {
                console.error('[Worker] Failed to persist scan error:', recordErr);
            }
        }
    }

    await job.updateProgress(95);

    let removedCount = 0;
    if (!targeted) {
        // Remove videos whose files no longer exist
        const videoPathsSet = new Set(videoFiles);
        const missingVideos = existingVideos.filter(v => !videoPathsSet.has(v.absolutePath));
        if (missingVideos.length > 0) {
            const missingIds = missingVideos.map(v => v.id);
            await prisma.video.deleteMany({ where: { id: { in: missingIds } } });
            removedCount = missingIds.length;
            console.log(`[Worker] Removed ${removedCount} videos that no longer exist on disk.`);
        }

        // Mark existing trailers as BYPASSED (covers videos not re-probed in this scan)
        const trailersByDuration = await prisma.video.updateMany({
            where: {
                libraryId: library.id,
                duration: { not: null, lt: TRAILER_MAX_DURATION },
                status: { notIn: ['BYPASSED', 'COMPRESSING'] },
            },
            data: {
                status: 'BYPASSED',
                isTrailer: true,
                bypassReason: 'Bande-annonce (durée < 8 min)',
                matchedProfileId: null,
                matchReason: null,
                compressedSizeBytes: null,
            },
        });
        if (trailersByDuration.count > 0) {
            console.log(`[Worker] Bypassed ${trailersByDuration.count} existing trailers (duration < ${TRAILER_MAX_DURATION}s)`);
        }

        for (const keyword of ['trailer', 'sample']) {
            const res = await prisma.video.updateMany({
                where: {
                    libraryId: library.id,
                    filename: { contains: keyword },
                    status: { notIn: ['BYPASSED', 'COMPRESSING'] },
                },
                data: {
                    status: 'BYPASSED',
                    isTrailer: true,
                    bypassReason: 'Bande-annonce (nom de fichier)',
                    matchedProfileId: null,
                    matchReason: null,
                    compressedSizeBytes: null,
                },
            });
            if (res.count > 0) {
                console.log(`[Worker] Bypassed ${res.count} existing trailers (filename contains "${keyword}")`);
            }
        }
    }

    // Enqueue newly matched videos (sorted by the configured encode sort)
    if (matchedCount > 0) {
        try {
            const { enqueueVideosForEncoding } = await import('../queue/engine');
            const enqueued = await enqueueVideosForEncoding();
            console.log(`[Worker] Enqueued ${enqueued} videos for encoding`);
        } catch (err) {
            console.error('[Worker] Error enqueueing videos:', err);
        }
    }

    if (!targeted) {
        await prisma.library.update({
            where: { id: libraryId },
            data: { lastScan: new Date() },
        });
    }

    console.log(`[Worker] Scan complete for ${library.name}. Added ${newCount} new, updated ${updatedCount} changed, removed ${removedCount}, errors ${errorCount}.`);
    return {
        scannedFiles: totalFiles,
        newlyAdded: newCount,
        updated: updatedCount,
        removed: removedCount,
        errors: errorCount,
        matched: matchedCount,
    };
}

const scanWorker = new Worker('library-scan', async (job: Job) => {
    try {
        return await runScan(job);
    } catch (error) {
        console.error(`[Worker] Error scanning library ${job.data?.libraryId}:`, error);
        // Update lastScan even on failure so the auto-scan scheduler doesn't retry immediately
        try {
            if (job.data?.libraryId && !(Array.isArray(job.data.videoIds) && job.data.videoIds.length > 0)) {
                await prisma.library.update({
                    where: { id: job.data.libraryId },
                    data: { lastScan: new Date() },
                });
            }
        } catch (updateErr) {
            console.error('[Worker] Failed to update lastScan after error:', updateErr);
        }
        throw error;
    }
}, {
    connection: { host: process.env.REDIS_HOST || 'peh-redis', port: 6379 }
});

scanWorker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed with error:`, err);
});

console.log('[Worker] Library scan worker initialized and listening.');
