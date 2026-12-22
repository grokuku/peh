import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import { prisma } from '../config/prisma';
import { recordCompression, recordVideoError } from './history';
import { cleanPouilleOutput } from './pouille';
import { beginEncodeLog, appendEncodeLog, finishEncodeLog } from './encodeLog';

const execFileAsync = promisify(execFile);

// Container name for Pouille Encoder (configurable via env)
const POUILLE_CONTAINER = process.env.POUILLE_CONTAINER_NAME || 'Pouille-encoder';

function stripAnsi(s: string): string {
    return s.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').replace(/\r/g, '');
}

async function getLibraryName(libraryId: string): Promise<string | null> {
    try {
        const lib = await prisma.library.findUnique({ where: { id: libraryId }, select: { name: true } });
        return lib?.name ?? null;
    } catch {
        return null;
    }
}

/**
 * Generate Pouille Encoder encode arguments from a CompressionProfile.
 * Returns an array of arguments (no shell interpolation = injection-safe).
 */
export function buildEncodeArgs(videoPath: string, profile: {
    type?: string;
    encoder?: string | null;
    container?: string | null;
    videoCQ?: number | null;
    videoMaxRate?: number | null;
    noCrop?: boolean;
    defaultLanguage?: string | null;
    unknownLanguage?: string | null;
    originalLanguage?: string | null;
    audioFilter?: string | null;
    textFilter?: string | null;
    cleanForceFlag?: boolean;
    noStreamsRename?: boolean;
    brBracket?: string | null;
    tagFilter?: string | null;
    maxGrowthRatio?: number | null;
    noFilterRemux?: boolean;
    noGrowthRemux?: boolean;
    threads?: number | null;
    noBackup?: boolean;
    backupDir?: string | null;
    tmpDir?: string | null;
    forceEncode?: boolean;
}, forceEncodeOverride = false): string[] {
    const args: string[] = [];

    // Mode
    const mode = profile.type === 'REMUX' ? 'remux' : 'encode';
    args.push(mode);

    // Encoder
    if (profile.encoder) args.push('--encoder', profile.encoder);

    // Container
    if (profile.container) args.push('--container', profile.container);

    // Video quality
    if (profile.videoCQ != null) args.push('--cq', String(profile.videoCQ));
    if (profile.videoMaxRate) args.push('--max-bitrate', String(profile.videoMaxRate));
    if (profile.noCrop) args.push('--no-crop');

    // Language settings
    if (profile.defaultLanguage) args.push('-d', profile.defaultLanguage);
    if (profile.unknownLanguage) args.push('-u', profile.unknownLanguage);
    if (profile.originalLanguage) args.push('-o', profile.originalLanguage);
    if (profile.audioFilter) args.push('--audio-filter', profile.audioFilter);
    if (profile.textFilter) args.push('--text-filter', profile.textFilter);

    // Stream processing
    if (profile.cleanForceFlag) args.push('--clean-force-flag');
    if (profile.noStreamsRename) args.push('--no-streams-rename');

    // Filtering
    if (profile.brBracket) args.push('--br-bracket', profile.brBracket);
    if (profile.tagFilter) args.push('--tag-filter', profile.tagFilter);
    if (profile.maxGrowthRatio != null) args.push('--max-growth-ratio', String(profile.maxGrowthRatio));
    if (profile.noFilterRemux) args.push('--no-filter-remux');
    if (profile.noGrowthRemux) args.push('--no-growth-remux');

    // System
    if (profile.threads != null) args.push('--thread', String(profile.threads));
    if (profile.noBackup) args.push('--no-backup');
    if (profile.backupDir) args.push('--backup-dir', profile.backupDir);
    if (profile.tmpDir) args.push('--tmp', profile.tmpDir);
    if (profile.forceEncode || forceEncodeOverride) args.push('--force-encode');

    // Video path as final argument
    args.push(videoPath);

    return args;
}

/**
 * Pre-flight check: verify file hasn't changed since it was scanned.
 * Returns the current file size if valid, or throws if the file changed/disappeared.
 */
async function preFlightCheck(videoId: string): Promise<{ currentSize: bigint; video: any }> {
    const video = await prisma.video.findUnique({ where: { id: videoId } });
    if (!video) throw new Error(`Video ${videoId} not found`);

    try {
        const stat = await fs.stat(video.absolutePath);
        const currentSize = BigInt(stat.size);

        // Pouille encodes/remuxes in place: for an already-processed video the
        // file on disk is the compressed version, so compare against the
        // compressed size. Comparing against the original size would flag every
        // processed video as "changed" and corrupt originalSizeBytes.
        const referenceSize = video.compressedSizeBytes ?? video.originalSizeBytes;

        if (currentSize !== referenceSize) {
            // File has been modified since scan — reset to UNTESTED.
            // The current file is the new reference: both sizes are cleared so
            // the matcher re-evaluates from scratch.
            await prisma.video.update({
                where: { id: videoId },
                data: {
                    status: 'UNTESTED',
                    originalSizeBytes: currentSize,
                    compressedSizeBytes: null,
                },
            });
            throw new Error(`File size changed for ${video.absolutePath}. Resetting to UNTESTED.`);
        }

        return { currentSize, video };
    } catch (err: any) {
        if (err.code === 'ENOENT') {
            await prisma.video.update({
                where: { id: videoId },
                data: { status: 'ERROR', encodeError: `File not found: ${video.absolutePath}` },
            });
            await recordVideoError({
                videoId,
                filename: video.filename,
                absolutePath: video.absolutePath,
                libraryId: video.libraryId,
                libraryName: await getLibraryName(video.libraryId),
                context: 'ENCODE',
                message: `File not found: ${video.absolutePath}`,
            });
            throw new Error(`File not found: ${video.absolutePath}`);
        }
        throw err;
    }
}

/**
 * Execute the encoding job for a video.
 * 1. Pre-flight check (file hasn't changed)
 * 2. Load the matched profile
 * 3. Build the Pouille Encoder command
 * 4. Execute via docker exec using execFile (injection-safe)
 * 5. On success: update compressed size, set SIZE_OK, record compression history
 * 6. On failure: set ERROR, record error history
 */
export async function executeEncodeJob(videoId: string): Promise<void> {
    try {
        await executeEncodeJobInner(videoId);
        finishEncodeLog(videoId, 'done');
    } catch (err) {
        finishEncodeLog(videoId, 'error');
        throw err;
    }
}

/**
 * Lance la commande docker en flux continu : stdout/stderr sont poussés au hub
 * de logs (SSE) au fur et à mesure, tout en les accumulant pour l'historique.
 */
function runDockerStreaming(
    dockerArgs: string[],
    videoId: string,
    timeoutMs: number,
): Promise<{ stdout: string; stderr: string }> {
    beginEncodeLog(videoId);
    return new Promise((resolve, reject) => {
        const child = spawn('docker', dockerArgs, { stdio: ['ignore', 'pipe', 'pipe'] });
        let stdout = '';
        let stderr = '';
        let timedOut = false;
        const MAX_BUF = 32 * 1024 * 1024;

        const timer = setTimeout(() => {
            timedOut = true;
            try { child.kill('SIGTERM'); } catch { /* ignore */ }
            setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } }, 5000);
        }, timeoutMs);

        child.stdout?.on('data', (chunk: Buffer) => {
            const s = chunk.toString('utf8');
            if (stdout.length < MAX_BUF) stdout += s;
            appendEncodeLog(videoId, s);
        });
        child.stderr?.on('data', (chunk: Buffer) => {
            const s = chunk.toString('utf8');
            if (stderr.length < MAX_BUF) stderr += s;
            appendEncodeLog(videoId, s);
        });
        child.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
        child.on('close', (code, signal) => {
            clearTimeout(timer);
            if (timedOut) {
                const e: any = new Error(`Command timed out after ${timeoutMs} ms`);
                e.stdout = stdout;
                e.stderr = stderr;
                e.code = 124;
                reject(e);
            } else if (code === 0) {
                resolve({ stdout, stderr });
            } else {
                const e: any = new Error(`docker exited with code ${code ?? signal}`);
                e.stdout = stdout;
                e.stderr = stderr;
                e.code = code;
                reject(e);
            }
        });
    });
}

async function executeEncodeJobInner(videoId: string): Promise<void> {
    const { video } = await preFlightCheck(videoId);
    const startedAt = new Date();

    if (!video.matchedProfileId) {
        throw new Error(`Video ${videoId} has no matched profile`);
    }

    const profile = await prisma.compressionProfile.findUnique({
        where: { id: video.matchedProfileId },
    });
    if (!profile) {
        throw new Error(`Profile ${video.matchedProfileId} not found`);
    }

    const libraryName = await getLibraryName(video.libraryId);

    await prisma.video.update({
        where: { id: videoId },
        data: { status: 'COMPRESSING' },
    });

    const encodeArgs = buildEncodeArgs(video.absolutePath, profile, video.compressedSizeBytes != null);
    const dockerArgs = ['exec', '-t', '-e', 'TERM=xterm', POUILLE_CONTAINER, ...encodeArgs];

    console.log(`[Encoder] Running: docker ${dockerArgs.join(' ')}`);

    try {
        const { stdout: rawStdout, stderr: rawStderr } = await runDockerStreaming(dockerArgs, videoId, 24 * 60 * 60 * 1000);
        const stdout = stripAnsi(rawStdout);
        const stderr = stripAnsi(rawStderr);
        const summaryOutput = cleanPouilleOutput(rawStdout, 12000);

        console.log(`[Encoder] Completed for ${video.filename}`);
        if (summaryOutput) console.log(`[Encoder] output:\n${summaryOutput.substring(0, 5000)}`);
        if (stderr) console.log(`[Encoder] stderr:\n${stderr.substring(0, 2000)}`);

        const newStat = await fs.stat(video.absolutePath);
        const newSize = BigInt(newStat.size);
        const originalSize = video.originalSizeBytes;
        const ratio = originalSize > 0n ? Number((newSize * 100n) / originalSize) / 100 : 0;
        const savedBytes = originalSize > newSize ? originalSize - newSize : 0n;
        console.log(`[Encoder] Video ${video.filename}: ${originalSize.toString()} -> ${newSize.toString()} bytes (ratio: ${ratio}x, saved: ${savedBytes.toString()} bytes)`);

        const finishedAt = new Date();
        const durationMs = finishedAt.getTime() - startedAt.getTime();
        const gainPercent = originalSize > 0n
            ? Math.round((Number(savedBytes) / Number(originalSize)) * 10000) / 100
            : 0;

        // Détection d'un encodage « sans gain » : Pouille peut annuler
        // l'encodage (ex. flux encodé > --max-growth-ratio) et se contenter de
        // remuxer l'original (quand --no-growth-remux n'est pas actif). Le
        // fichier est alors identique (0 % de gain) : ce n'est PAS une
        // compression réussie. On marque la vidéo BYPASSED avec la raison et
        // on journalise l'évènement dans l'historique des erreurs.
        const isEncode = profile.type !== 'REMUX';
        const minExpectedGain = profile.maxGrowthRatio && profile.maxGrowthRatio > 0 && profile.maxGrowthRatio < 100
            ? (100 - profile.maxGrowthRatio) * 0.25
            : 0;
        const noGain = isEncode && (
            savedBytes <= 0n ||
            gainPercent <= 0.5 ||
            (minExpectedGain > 0 && gainPercent < minExpectedGain)
        );

        if (noGain) {
            const failLines = summaryOutput
                .split('\n')
                .map((l) => l.trim())
                .filter((l) => /^(Wrn|Warn|Error)\b/i.test(l));
            const skipped = /\bSkipped\s*$/m.test(stdout);

            // Échec réel (ex. mkvextract exit Code: 1 → extraction des flux
            // impossible, disque tmp plein…) : on marque ERROR pour permettre
            // un retry, avec les lignes d'avertissement dans le message.
            if (failLines.length > 0 || skipped) {
                const detail = failLines.join(' ; ') || 'encodage annulé (Skipped)';
                const integrityIssue = /mkvextract|matroska|resync/i.test(summaryOutput) || /mkvextract/i.test(detail);
                const message = integrityIssue
                    ? `Fichier probablement corrompu — extraction mkvextract échouée (${detail})`
                    : `Encodage échoué — ${detail}`;
                console.warn(`[Encoder] Skipped/failed for ${video.filename}: ${message}`);

                await prisma.video.update({
                    where: { id: videoId },
                    data: {
                        status: 'ERROR',
                        encodeError: message.slice(0, 5000),
                        lastEncodeOutput: summaryOutput,
                    },
                });

                await recordVideoError({
                    videoId,
                    filename: video.filename,
                    absolutePath: video.absolutePath,
                    libraryId: video.libraryId,
                    libraryName,
                    profileId: profile.id,
                    profileName: profile.name,
                    context: integrityIssue ? 'INTEGRITY' : 'ENCODE',
                    message,
                    details: [
                        summaryOutput ? `--- sortie ---\n${summaryOutput}` : '',
                        stderr ? `--- stderr ---\n${stderr}` : '',
                    ].filter(Boolean).join('\n'),
                });
                return;
            }

            const message = profile.maxGrowthRatio && profile.maxGrowthRatio > 0 && profile.maxGrowthRatio < 100
                ? `Aucune compression obtenue (gain ${gainPercent.toFixed(2)} %) : le flux encodé dépasse le ratio de croissance max (${profile.maxGrowthRatio} %) — Pouille a conservé/remuxé l'original.`
                : `Aucune compression obtenue (gain ${gainPercent.toFixed(2)} %) — fichier inchangé ou remuxé par Pouille.`;

            console.warn(`[Encoder] No compression for ${video.filename}: ${message}`);

            await prisma.video.update({
                where: { id: videoId },
                data: {
                    status: 'BYPASSED',
                    originalSizeBytes: newSize,
                    compressedSizeBytes: null,
                    matchedProfileId: null,
                    matchReason: null,
                    bypassReason: message.slice(0, 500),
                    encodeError: null,
                    lastEncodeOutput: summaryOutput,
                },
            });

            await recordVideoError({
                videoId,
                filename: video.filename,
                absolutePath: video.absolutePath,
                libraryId: video.libraryId,
                libraryName,
                profileId: profile.id,
                profileName: profile.name,
                context: 'ENCODE',
                message,
                details: [
                    summaryOutput ? `--- sortie ---\n${summaryOutput}` : '',
                    stderr ? `--- stderr ---\n${stderr}` : '',
                ].filter(Boolean).join('\n'),
            });
            return;
        }

        // Débits avant/après calculés de façon homogène (débit moyen du fichier
        // complet, taille / durée) au lieu de comparer un débit de piste vidéo
        // à un débit fichier.
        const originalBitrate = video.duration && video.duration > 0
            ? BigInt(Math.round((Number(originalSize) * 8) / video.duration))
            : video.bitrate;
        const compressedBitrate = video.duration && video.duration > 0
            ? BigInt(Math.round((Number(newSize) * 8) / video.duration))
            : null;

        await prisma.video.update({
            where: { id: videoId },
            data: {
                status: 'SIZE_OK',
                compressedSizeBytes: newSize,
                lastEncodeOutput: summaryOutput,
                encodeError: null,
            },
        });

        await recordCompression({
            videoId,
            filename: video.filename,
            absolutePath: video.absolutePath,
            libraryId: video.libraryId,
            libraryName,
            profileId: profile.id,
            profileName: profile.name,
            startedAt,
            finishedAt,
            durationMs,
            originalSizeBytes: originalSize,
            compressedSizeBytes: newSize,
            originalBitrate,
            compressedBitrate,
            originalVideoCodec: video.videoCodec,
            compressedVideoCodec: profile.encoder ?? video.videoCodec,
            originalWidth: video.width,
            originalHeight: video.height,
            compressedWidth: video.width,
            compressedHeight: video.height,
            originalDuration: video.duration,
            compressedDuration: video.duration,
            gainBytes: savedBytes,
            gainPercent,
            output: summaryOutput,
        });
    } catch (err: any) {
        const stdoutRaw = String(err?.stdout ?? '');
        const stderrRaw = String(err?.stderr ?? '');
        const summaryOutput = cleanPouilleOutput(stdoutRaw, 12000);
        const stderr = stripAnsi(stderrRaw);
        const message = String(err?.message ?? 'Unknown error').slice(0, 5000);
        console.error(`[Encoder] Failed for ${video.filename}:`, message);

        await prisma.video.update({
            where: { id: videoId },
            data: {
                status: 'ERROR',
                encodeError: message,
            },
        });

        const details = [
            summaryOutput ? `--- sortie ---\n${summaryOutput}` : '',
            stderr ? `--- stderr ---\n${stderr}` : '',
        ].filter(Boolean).join('\n');

        await recordVideoError({
            videoId,
            filename: video.filename,
            absolutePath: video.absolutePath,
            libraryId: video.libraryId,
            libraryName,
            profileId: profile.id,
            profileName: profile.name,
            context: 'ENCODE',
            message,
            details,
        });

        throw err;
    }
}

/**
 * Restore a video from its backup using Pouille Encoder's restore command.
 * After restoring, the video status is reset to SIZE_OK with the original file size.
 */
export async function restoreVideo(videoId: string): Promise<{ originalPath: string; restored: boolean }> {
    const video = await prisma.video.findUnique({ where: { id: videoId } });
    if (!video) throw new Error(`Video ${videoId} not found`);

    const dockerArgs = ['exec', '-t', '-e', 'TERM=xterm', POUILLE_CONTAINER, 'restore', video.absolutePath];

    console.log(`[Restore] Running: docker ${dockerArgs.join(' ')}`);

    try {
        const { stdout: rawStdout } = await execFileAsync('docker', dockerArgs, {
            timeout: 30 * 60 * 1000,
            maxBuffer: 32 * 1024 * 1024,
        });
        stripAnsi(rawStdout);

        // After restore, get the new file size and update video status
        const stat = await fs.stat(video.absolutePath);
        const newSize = BigInt(stat.size);

        await prisma.video.update({
            where: { id: videoId },
            data: {
                status: 'SIZE_OK',
                originalSizeBytes: newSize,
                compressedSizeBytes: null,
                encodeError: null,
                lastEncodeOutput: null,
            },
        });

        console.log(`[Restore] Restored ${video.filename}, new size: ${newSize.toString()} bytes`);
        return { originalPath: video.absolutePath, restored: true };
    } catch (err: any) {
        const message = `Restore failed: ${String(err?.message ?? 'Unknown error').substring(0, 2000)}`;
        console.error(`[Restore] Failed for ${video.filename}:`, err?.message);

        await prisma.video.update({
            where: { id: videoId },
            data: {
                encodeError: message,
            },
        });

        const details = [
            stripAnsi(String(err?.stdout ?? '')) ? `--- stdout ---\n${stripAnsi(String(err.stdout))}` : '',
            stripAnsi(String(err?.stderr ?? '')) ? `--- stderr ---\n${stripAnsi(String(err.stderr))}` : '',
        ].filter(Boolean).join('\n');

        await recordVideoError({
            videoId,
            filename: video.filename,
            absolutePath: video.absolutePath,
            libraryId: video.libraryId,
            libraryName: await getLibraryName(video.libraryId),
            context: 'RESTORE',
            message,
            details,
        });

        throw err;
    }
}
