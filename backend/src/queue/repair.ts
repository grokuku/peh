import { Worker, Job } from 'bullmq';
import fs from 'fs/promises';
import path from 'path';
import { prisma } from '../config/prisma';
import { runPouille, cleanPouilleOutput } from '../services/pouille';
import { recordVideoError } from '../services/history';
import { scanQueue } from './engine';

const redisConnection = { host: process.env.REDIS_HOST || 'peh-redis', port: 6379 };

export interface RepairJobData {
    videoId?: string | null;
    absolutePath: string;
    filename?: string | null;
    libraryId?: string | null;
    libraryName?: string | null;
}

/**
 * Réparation d'un MKV corrompu : mkvmerge réécrit le fichier dans un
 * `<nom>.repaired.mkv` dans le même dossier. Si le multiplexage aboutit
 * (exit 0 ou 1 — 1 = terminé avec avertissements), l'original est renommé en
 * `<fichier>.corrupt` (ignoré par les scans) et le fichier réparé prend sa
 * place ; la vidéo repasse UNTESTED puis est ré-analysée.
 */
const repairWorker = new Worker('repair', async (job: Job<RepairJobData>) => {
    const { videoId, absolutePath, libraryId, libraryName } = job.data;
    const filename = job.data.filename || path.basename(absolutePath);
    const dir = path.dirname(absolutePath);
    const ext = path.extname(absolutePath);
    const baseNoExt = path.basename(absolutePath, ext);
    const repairedPath = path.join(dir, `${baseNoExt}.repaired${ext}`);
    const backupPath = `${absolutePath}.corrupt`;

    console.log(`[Repair] Starting mkvmerge for ${filename} → ${repairedPath}`);

    const res = await runPouille(['mkvmerge', '-o', repairedPath, absolutePath], 8 * 60 * 60 * 1000);
    const output = cleanPouilleOutput(`${res.rawStdout}\n${res.rawStderr}`, 20000);
    const mkvmergeOk = !res.timedOut && (res.exitCode === 0 || res.exitCode === 1);

    let repairedSize = 0n;
    try {
        const st = await fs.stat(repairedPath);
        repairedSize = BigInt(st.size);
    } catch {
        repairedSize = 0n;
    }

    if (!mkvmergeOk || repairedSize <= 0n) {
        // Échec : on nettoie le fichier partiel
        try { await fs.unlink(repairedPath); } catch { /* ignore */ }
        const message = `Réparation échouée (mkvmerge exit ${res.exitCode}${res.timedOut ? ', timeout' : ''})`;
        console.error(`[Repair] ${message} for ${filename}`);
        await recordVideoError({
            videoId: videoId ?? null,
            filename,
            absolutePath,
            libraryId: libraryId ?? null,
            libraryName: libraryName ?? null,
            context: 'INTEGRITY',
            message,
            details: output,
        });
        throw new Error(message);
    }

    // Swap : original → .corrupt (nom unique si besoin), réparé → chemin d'origine
    let finalBackup = backupPath;
    try {
        await fs.access(backupPath);
        finalBackup = `${absolutePath}.corrupt.${Date.now()}`;
    } catch {
        // n'existe pas encore
    }

    await fs.rename(absolutePath, finalBackup);
    await fs.rename(repairedPath, absolutePath);

    let newStat;
    try {
        newStat = await fs.stat(absolutePath);
    } catch {
        newStat = null;
    }

    if (videoId) {
        await prisma.video.update({
            where: { id: videoId },
            data: {
                status: 'UNTESTED',
                originalSizeBytes: BigInt(newStat?.size ?? Number(repairedSize)),
                compressedSizeBytes: null,
                matchedProfileId: null,
                matchReason: null,
                bypassReason: null,
                encodeError: null,
                lastEncodeOutput: null,
                ...(newStat ? { lastModified: newStat.mtime } : {}),
            },
        }).catch((err) => console.error('[Repair] Failed to reset video after repair:', err));

        await prisma.videoError.updateMany({
            where: { videoId, context: 'INTEGRITY', resolvedAt: null },
            data: { resolvedAt: new Date() },
        }).catch(() => {});
    }

    await recordVideoError({
        videoId: videoId ?? null,
        filename,
        absolutePath,
        libraryId: libraryId ?? null,
        libraryName: libraryName ?? null,
        context: 'INTEGRITY',
        message: `Fichier réparé par mkvmerge${res.exitCode === 1 ? ' (avec avertissements)' : ''} — original conservé sous ${finalBackup}`,
        details: output,
        resolvedAt: new Date(),
    });

    // Ré-analyse ciblée de la vidéo réparée (dryrun Pouille)
    if (videoId && libraryId) {
        try {
            await scanQueue.add('scan-library', { libraryId, videoIds: [videoId] });
        } catch (err) {
            console.error('[Repair] Failed to queue scan after repair:', err);
        }
    }

    console.log(`[Repair] Done for ${filename} (exit=${res.exitCode}, size=${repairedSize.toString()} bytes)`);
    return { repairedSize: repairedSize.toString(), exitCode: res.exitCode };
}, {
    connection: redisConnection,
    concurrency: 1,
});

repairWorker.on('failed', (job, err) => {
    console.error(`[Repair] Job ${job?.id} failed:`, err.message);
});

console.log('[Repair] Worker initialized and listening.');
