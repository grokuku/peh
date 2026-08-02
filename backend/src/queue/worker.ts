import { Worker, Job } from 'bullmq';
import { prisma } from '../config/prisma';
import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { XMLParser } from 'fast-xml-parser';
import { matchLibraryVideos } from '../services/matcher';

const execFileAsync = promisify(execFile);
const xmlParser = new XMLParser();

const SUPPORTED_EXTENSIONS = ['.mkv', '.mp4', '.mov', '.avi', '.m2ts'];
const TRAILER_MAX_DURATION = 480; // 8 minutes (seconds)

/**
 * Detect trailers by filename (e.g. "movie-trailer.mp4", "official_trailer.mkv", "sample.mkv").
 * Checked before ffprobe to save time.
 */
function isTrailerByFilename(filename: string): boolean {
    const lower = filename.toLowerCase();
    return lower.includes('trailer') || lower.includes('sample');
}

/**
 * Extract video stream metadata via ffprobe.
 * Returns { width, height, videoCodec, duration, bitrate } or partial data on failure.
 */
async function probeFile(filePath: string, fileSizeBytes?: bigint): Promise<{
    width?: number;
    height?: number;
    videoCodec?: string;
    duration?: number | null;
    bitrate?: bigint;
}> {
    try {
        const { stdout } = await execFileAsync('ffprobe', [
            '-v', 'error', '-select_streams', 'v:0',
            '-show_entries', 'stream=width,height,codec_name',
            '-show_entries', 'format=duration,bit_rate',
            '-of', 'json', filePath
        ]);
        const probeData = JSON.parse(stdout);
        const result: any = {};
        
        if (probeData.streams && probeData.streams.length > 0) {
            const stream = probeData.streams[0];
            result.width = stream.width;
            result.height = stream.height;
            result.videoCodec = stream.codec_name;
        }
        if (probeData.format) {
            result.duration = probeData.format.duration ? parseFloat(probeData.format.duration) : null;
            
            if (probeData.format.bit_rate && probeData.format.bit_rate !== 'N/A') {
                const cleanBitrate = String(probeData.format.bit_rate).split('.')[0];
                if (!isNaN(Number(cleanBitrate))) {
                    result.bitrate = BigInt(cleanBitrate);
                }
            }

            // Fallback: compute the effective bitrate from size + duration when the
            // container reports none (ffprobe returns "N/A" for many MKV remuxes).
            if (result.bitrate == null && fileSizeBytes != null && result.duration != null && result.duration > 0) {
                result.bitrate = BigInt(Math.round((Number(fileSizeBytes) * 8) / result.duration));
            }
        }
        return result;
    } catch (err) {
        console.warn(`[Worker] Failed to run ffprobe for ${filePath}`);
        return {};
    }
}

async function fileExists(filePath: string): Promise<boolean> {
    try {
        await fs.access(filePath, constants.F_OK);
        return true;
    } catch {
        return false;
    }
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

/**
 * Parse `Pouille-encoder stats` output.
 *
 * Real output format (binary units — 1 GBi = 1024³ bytes):
 *   Nb. Encode:   0                           Nb. Remux:    1
 *   From:         21.25 GBi                   To:           21.23 GBi
 *   Gain:         14.47 MBi                   Shrunk by:    0 %
 *   Over 1 videos
 *
 * `From` = size before the last processing, `To` = size after it.
 */
function parsePouilleStats(stdout: string): {
    nbEncode: number;
    nbRemux: number;
    fromBytes?: bigint;
    toBytes?: bigint;
} {
    const nbEncode = parseInt(stdout.match(/Nb\. Encode:\s+(\d+)/i)?.[1] ?? '0', 10) || 0;
    const nbRemux = parseInt(stdout.match(/Nb\. Remux:\s+(\d+)/i)?.[1] ?? '0', 10) || 0;

    const parseSize = (label: 'From' | 'To'): bigint | undefined => {
        const m = stdout.match(new RegExp(`${label}:\\s+([\\d.,]+)\\s*([KMGTP])?B?i?`, 'i'));
        if (!m) return undefined;
        const value = parseFloat(m[1].replace(/,/g, ''));
        if (isNaN(value)) return undefined;
        const unit = (m[2] || '').toUpperCase();
        const multipliers: Record<string, bigint> = {
            'K': 1024n, 'M': 1048576n, 'G': 1073741824n, 'T': 1099511627776n, 'P': 1125899906842624n,
        };
        const mult = unit ? multipliers[unit] || 1n : 1n;
        // Keep 2-decimal precision: 21.25 GBi → 2125 × 2^30 / 100
        return BigInt(Math.round(value * 100)) * mult / 100n;
    };

    return {
        nbEncode,
        nbRemux,
        fromBytes: parseSize('From'),
        toBytes: parseSize('To'),
    };
}

const scanWorker = new Worker('library-scan', async (job: Job) => {
    const { libraryId, force = false } = job.data;
    console.log(`[Worker] Starting scan for library ID: ${libraryId}${force ? ' (FORCE)' : ''}`);

    try {
        const library = await prisma.library.findUnique({ where: { id: libraryId } });
        if (!library) throw new Error(`Library with id ${libraryId} not found`);

        // === OPTIMIZATION: Batch fetch all existing videos for this library ===
        const existingVideos = await prisma.video.findMany({
            where: { libraryId: library.id },
            select: { id: true, absolutePath: true, originalSizeBytes: true, compressedSizeBytes: true },
        });
        const existingMap = new Map(existingVideos.map(v => [v.absolutePath, v]));

        const videoFiles = await walkDir(library.path);
        const totalFiles = videoFiles.length;
        console.log(`[Worker] Found ${totalFiles} video files (${existingMap.size} already known).`);
        await job.updateProgress(5); // 5% = directory walk complete

        let newCount = 0;
        let updatedCount = 0;
        let lastProgressReport = 5;

        for (let i = 0; i < totalFiles; i++) {
            const filePath = videoFiles[i];

            // Report progress periodically (every 5% or every 100 files, whichever is less frequent)
            const progressPct = 5 + Math.round(((i + 1) / totalFiles) * 90); // 5% → 95%
            if (progressPct >= lastProgressReport + 5 || (i + 1) % 100 === 0) {
                if (progressPct !== lastProgressReport) {
                    await job.updateProgress(progressPct);
                    lastProgressReport = progressPct;
                }
            }

            const existing = existingMap.get(filePath);

            // Get current file stats
            let stats;
            try {
                stats = await fs.stat(filePath);
            } catch (err: any) {
                if (err.code === 'ENOENT') continue; // File disappeared between walk and stat
                throw err;
            }

            if (existing) {
                // Compare against the compressed size when the file was already
                // processed (Pouille encodes in place, so fs.stat returns the
                // compressed size, which never equals the stored original size).
                const referenceSize = existing.compressedSizeBytes ?? existing.originalSizeBytes;
                const fileChanged = BigInt(stats.size) !== referenceSize;

                if (!force && !fileChanged) {
                    // Skip unchanged files (normal behavior)
                    continue;
                }

                // Re-probe the file (changed file, or force rescan)
                const fileBasename = path.basename(filePath);

                // Trailer by filename (checked before ffprobe to save time)
                if (isTrailerByFilename(fileBasename)) {
                    await prisma.video.update({
                        where: { id: existing.id },
                        data: {
                            originalSizeBytes: BigInt(stats.size),
                            status: 'BYPASSED',
                            bypassReason: 'Bande-annonce (nom de fichier)',
                            compressedSizeBytes: null,
                            matchedProfileId: null,
                            encodeError: null,
                            lastEncodeOutput: null,
                        },
                    });
                    updatedCount++;
                    console.log(`[Worker] Trailer detected by filename, bypassing: ${filePath}`);
                    continue;
                }

                const probe = await probeFile(filePath, BigInt(stats.size));

                // Trailer by duration
                if (probe.duration != null && probe.duration < TRAILER_MAX_DURATION) {
                    await prisma.video.update({
                        where: { id: existing.id },
                        data: {
                            originalSizeBytes: BigInt(stats.size),
                            status: 'BYPASSED',
                            bypassReason: 'Bande-annonce (durée < 8 min)',
                            duration: probe.duration,
                            width: probe.width ?? null,
                            height: probe.height ?? null,
                            bitrate: probe.bitrate ?? null,
                            videoCodec: probe.videoCodec ?? null,
                            compressedSizeBytes: null,
                            matchedProfileId: null,
                            encodeError: null,
                            lastEncodeOutput: null,
                        },
                    });
                } else {
                    // Reset to UNTESTED with fresh metadata so the matcher can work
                    const updateData: any = {
                        originalSizeBytes: BigInt(stats.size),
                        status: 'UNTESTED',
                        duration: probe.duration ?? null,
                        width: probe.width ?? null,
                        height: probe.height ?? null,
                        bitrate: probe.bitrate ?? null,
                        videoCodec: probe.videoCodec ?? null,
                        matchedProfileId: null,
                        encodeError: null,
                        lastEncodeOutput: null,
                    };

                    // Re-check Pouille stats (force rescan or changed file)
                    if (force || fileChanged) {
                        updateData.compressedSizeBytes = null;
                        const pouilleContainer = process.env.POUILLE_CONTAINER_NAME || 'Pouille-encoder';
                        try {
                            const { stdout: rawStdout } = await execFileAsync('docker', [
                                'exec', '-t', '-e', 'TERM=xterm', pouilleContainer,
                                'stats', filePath
                            ], { timeout: 30 * 1000 });
                            const stdout = rawStdout.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '');

                            const pouille = parsePouilleStats(stdout);
                            if (pouille.nbEncode >= 1 || pouille.nbRemux >= 1) {
                                const statsSize = BigInt(stats.size);
                                if (pouille.toBytes != null && pouille.toBytes > 0n) {
                                    // Pouille encodes/remuxes in place: the current file is the
                                    // processed one when its size matches `To` (within display
                                    // rounding, ~1% tolerance).
                                    const toStatsRatio = Math.abs(Number(pouille.toBytes) - Number(statsSize)) / Math.max(Number(statsSize), 1);
                                    if (toStatsRatio < 0.01) {
                                        if (pouille.fromBytes != null && pouille.fromBytes > 0n) {
                                            // Restore the true original size before processing
                                            updateData.originalSizeBytes = pouille.fromBytes;
                                        }
                                        updateData.compressedSizeBytes = pouille.toBytes;
                                    }
                                    // If the current file no longer matches `To`, it was replaced
                                    // by an original/modified version after processing → keep
                                    // originalSizeBytes = stats.size and compressedSizeBytes = null.
                                } else {
                                    // Processed but no size parsed → mark as processed with current size
                                    updateData.compressedSizeBytes = statsSize;
                                }
                            }
                        } catch (err) {
                            // Normal if file not compressed yet
                        }
                    }

                    await prisma.video.update({
                        where: { id: existing.id },
                        data: updateData,
                    });
                }
                updatedCount++;
                console.log(`[Worker] ${force ? 'Force re-probed' : 'File changed, re-probed'}: ${filePath} (duration=${probe.duration ?? 'unknown'}s)`);
                continue;
            }

            // === New file: process metadata ===
            const fileDir = path.dirname(filePath);
            const fileNameNoExt = path.parse(filePath).name;
            const fileBasename = path.basename(filePath);

            // 1. Base data
            let videoData: any = {
                filename: fileBasename,
                absolutePath: filePath,
                lastModified: stats.mtime,
                originalSizeBytes: BigInt(stats.size),
                status: 'UNTESTED',
                libraryId: library.id
            };

            // 1.5 Trailer by filename (checked before ffprobe to save time)
            if (isTrailerByFilename(fileBasename)) {
                videoData.status = 'BYPASSED';
                videoData.bypassReason = 'Bande-annonce (nom de fichier)';
                console.log(`[Worker] Trailer detected by filename, bypassing: ${filePath}`);
                await prisma.video.create({ data: videoData });
                newCount++;
                continue;
            }

            // 2. NFO Parsing (Metadata)
            try {
                const nfoPath = path.join(fileDir, `${fileNameNoExt}.nfo`);
                if (await fileExists(nfoPath)) {
                    const nfoContent = await fs.readFile(nfoPath, 'utf8');
                    const parsedNfo = xmlParser.parse(nfoContent);
                    
                    if (parsedNfo.episodedetails) {
                        videoData.episode = parseInt(parsedNfo.episodedetails.episode) || null;
                        videoData.season = parseInt(parsedNfo.episodedetails.season) || null;
                        
                        // Find tvshow.nfo in parent or grandparent dir
                        const parentDir = path.dirname(fileDir);
                        const tvshowNfoPath1 = path.join(fileDir, 'tvshow.nfo');
                        const tvshowNfoPath2 = path.join(parentDir, 'tvshow.nfo');
                        
                        let showNfoPath = null;
                        if (await fileExists(tvshowNfoPath1)) showNfoPath = tvshowNfoPath1;
                        else if (await fileExists(tvshowNfoPath2)) showNfoPath = tvshowNfoPath2;
                        
                        if (showNfoPath) {
                            const showNfoContent = await fs.readFile(showNfoPath, 'utf8');
                            const parsedShow = xmlParser.parse(showNfoContent);
                            if (parsedShow.tvshow && parsedShow.tvshow.title) {
                                videoData.seriesTitle = String(parsedShow.tvshow.title);
                            }
                        }
                    } else if (parsedNfo.movie) {
                        videoData.seriesTitle = parsedNfo.movie.title ? String(parsedNfo.movie.title) : null;
                    }
                }
            } catch (err) {
                console.warn(`[Worker] Failed to parse NFO for ${filePath}`);
            }

            // 3. FFprobe (Technical details) — reuse the helper
            try {
                const probe = await probeFile(filePath, BigInt(stats.size));
                if (probe.width != null) videoData.width = probe.width;
                if (probe.height != null) videoData.height = probe.height;
                if (probe.videoCodec != null) videoData.videoCodec = probe.videoCodec;
                if (probe.duration != null) videoData.duration = probe.duration;
                if (probe.bitrate != null) videoData.bitrate = probe.bitrate;

                // Trailer detection: skip NFO and stats for short videos
                if (probe.duration != null && probe.duration < TRAILER_MAX_DURATION) {
                    videoData.status = 'BYPASSED';
                    videoData.bypassReason = 'Bande-annonce (durée < 8 min)';
                    console.log(`[Worker] Trailer detected, bypassing: ${filePath} (${probe.duration}s)`);
                }
            } catch (err) {
                console.warn(`[Worker] Failed to run ffprobe for ${filePath}`);
            }

            // 4. Pouille Encoder Stats — skip if already bypassed (trailer)
            if (videoData.status !== 'BYPASSED') {
                const pouilleContainer = process.env.POUILLE_CONTAINER_NAME || 'Pouille-encoder';
                try {
                    const { stdout: rawStdout } = await execFileAsync('docker', [
                        'exec', '-t', '-e', 'TERM=xterm', pouilleContainer,
                        'stats', filePath
                    ], { timeout: 30 * 1000 });
                    const stdout = rawStdout.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '');

                    const pouille = parsePouilleStats(stdout);
                    if (pouille.nbEncode >= 1 || pouille.nbRemux >= 1) {
                        if (pouille.fromBytes != null && pouille.fromBytes > 0n) {
                            // True original size before processing (more accurate than fs.stat)
                            videoData.originalSizeBytes = pouille.fromBytes;
                        }
                        if (pouille.toBytes != null && pouille.toBytes > 0n) {
                            videoData.compressedSizeBytes = pouille.toBytes;
                        } else {
                            // Processed but no size parsed → current size is the reference
                            videoData.compressedSizeBytes = BigInt(stats.size);
                        }
                    }
                } catch (err) {
                    // Normal if file not compressed yet
                }
            }

            // Save to Database
            await prisma.video.create({ data: videoData });
            newCount++;
        }

        // Progress: file processing done (95%), moving to removal + matching
        await job.updateProgress(95);

        // Remove videos whose files no longer exist
        const videoPathsSet = new Set(videoFiles);
        const missingVideos = existingVideos.filter(v => !videoPathsSet.has(v.absolutePath));
        if (missingVideos.length > 0) {
            const missingIds = missingVideos.map(v => v.id);
            await prisma.video.deleteMany({
                where: { id: { in: missingIds } },
            });
            console.log(`[Worker] Removed ${missingIds.length} videos that no longer exist on disk.`);
        }

        // Phase 2.5: Mark existing trailers as BYPASSED
        // After processing all files and removing missing ones,
        // also mark any videos with known short duration as bypassed.
        const trailersByDuration = await prisma.video.updateMany({
            where: {
                libraryId: library.id,
                duration: { not: null, lt: TRAILER_MAX_DURATION },
                status: { notIn: ['BYPASSED', 'COMPRESSING'] },
            },
            data: {
                status: 'BYPASSED',
                bypassReason: 'Bande-annonce (durée < 8 min)',
                matchedProfileId: null,
                compressedSizeBytes: null,
            },
        });
        if (trailersByDuration.count > 0) {
            console.log(`[Worker] Bypassed ${trailersByDuration.count} existing trailers (duration < ${TRAILER_MAX_DURATION}s)`);
        }

        // Also mark videos whose filename looks like a trailer ("trailer" or "sample")
        const trailersByFilename = await prisma.video.updateMany({
            where: {
                libraryId: library.id,
                filename: { contains: 'trailer' },
                status: { notIn: ['BYPASSED', 'COMPRESSING'] },
            },
            data: {
                status: 'BYPASSED',
                bypassReason: 'Bande-annonce (nom de fichier)',
                matchedProfileId: null,
                compressedSizeBytes: null,
            },
        });
        if (trailersByFilename.count > 0) {
            console.log(`[Worker] Bypassed ${trailersByFilename.count} existing trailers (filename contains "trailer")`);
        }
        const trailersBySample = await prisma.video.updateMany({
            where: {
                libraryId: library.id,
                filename: { contains: 'sample' },
                status: { notIn: ['BYPASSED', 'COMPRESSING'] },
            },
            data: {
                status: 'BYPASSED',
                bypassReason: 'Bande-annonce (nom de fichier)',
                matchedProfileId: null,
                compressedSizeBytes: null,
            },
        });
        if (trailersBySample.count > 0) {
            console.log(`[Worker] Bypassed ${trailersBySample.count} existing trailers (filename contains "sample")`);
        }

        // Phase 3: Run waterfall matching on all UNTESTED videos
        console.log(`[Worker] Running matcher for library ${library.name}...`);
        const matchResult = await matchLibraryVideos(library.id);
        console.log(`[Worker] Matcher result: ${matchResult.matched} matched, ${matchResult.sizeOk} size_ok, ${matchResult.errors} errors`);

        // Phase 4: Enqueue matched videos for encoding
        if (matchResult.matched > 0) {
            try {
                const { enqueueVideosForEncoding } = await import('../queue/engine');
                const enqueued = await enqueueVideosForEncoding();
                console.log(`[Worker] Enqueued ${enqueued} videos for encoding`);
            } catch (err) {
                console.error('[Worker] Error enqueueing videos:', err);
            }
        }

        // Record scan completion timestamp for autoScan scheduling
        await prisma.library.update({
            where: { id: libraryId },
            data: { lastScan: new Date() },
        });

        console.log(`[Worker] Scan complete for ${library.name}. Added ${newCount} new, updated ${updatedCount} changed, removed ${missingVideos.length} missing.`);
        return { scannedFiles: videoFiles.length, newlyAdded: newCount, updated: updatedCount, removed: missingVideos.length };

    } catch (error) {
        console.error(`[Worker] Error scanning library ${libraryId}:`, error);
        // Update lastScan even on failure so the auto-scan scheduler doesn't
        // retry immediately every 60s (infinite loop on persistent errors like ENOENT).
        try {
            await prisma.library.update({
                where: { id: libraryId },
                data: { lastScan: new Date() },
            });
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