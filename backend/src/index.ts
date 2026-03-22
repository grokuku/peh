import express from 'express';
import path from 'path';
import fs from 'fs';
import { Queue } from 'bullmq';
import { PrismaClient } from '@prisma/client';

import './queue/worker';

// Fix for BigInt JSON serialization
(BigInt.prototype as any).toJSON = function () {
    return this.toString();
};

const prisma = new PrismaClient();
const app = express();
const PORT = process.env.PORT || 3000;

const scanQueue = new Queue('library-scan', { 
    connection: { host: 'peh-redis', port: 6379 } 
});

app.use(express.json());

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', message: 'PEF Backend is running' });
});

// --- Libraries CRUD ---
app.get('/api/libraries', async (req, res) => {
    try {
        // On récupère les bibliothèques avec le compte des vidéos
        const libs = await prisma.library.findMany({
            include: {
                _count: { select: { videos: true } }
            }
        });
        
        // On demande à la BDD de faire la somme des tailles par bibliothèque
        const sizes = await prisma.video.groupBy({
            by:['libraryId'],
            _sum: { originalSizeBytes: true }
        });

        const parsedLibs = libs.map(l => {
            // On associe la taille calculée à la bonne bibliothèque
            const libSizeInfo = sizes.find(s => s.libraryId === l.id);
            const libSize = libSizeInfo?._sum?.originalSizeBytes || 0n;
            
            return {
                ...l,
                profileIds: JSON.parse(l.profileIds),
                videoCount: l._count.videos,
                totalSize: Number(libSize) // Conversion du BigInt pour le JSON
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
        const { name, path: libPath, autoScan, profileIds } = req.body;
        const lib = await prisma.library.create({
            data: {
                name,
                path: libPath,
                autoScan: Boolean(autoScan),
                profileIds: JSON.stringify(profileIds ||[])
            }
        });
        res.json({ ...lib, profileIds: JSON.parse(lib.profileIds), videoCount: 0, totalSize: 0 });
    } catch (err) {
        console.error('Error creating library:', err);
        res.status(500).json({ error: 'Failed to create library' });
    }
});

app.put('/api/libraries/:id', async (req, res) => {
    try {
        const { id } = req.params;
        const { name, path: libPath, autoScan, profileIds } = req.body;
        const lib = await prisma.library.update({
            where: { id },
            data: {
                name,
                path: libPath,
                autoScan: Boolean(autoScan),
                profileIds: JSON.stringify(profileIds ||[])
            }
        });
        res.json({ ...lib, profileIds: JSON.parse(lib.profileIds) });
    } catch (err) {
        console.error('Error updating library:', err);
        res.status(500).json({ error: 'Failed to update library' });
    }
});

app.delete('/api/libraries/:id', async (req, res) => {
    try {
        const { id } = req.params;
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
        const mappedVideos = videos.map(v => ({
            ...v,
            originalSizeBytes: Number(v.originalSizeBytes),
            compressedSizeBytes: v.compressedSizeBytes ? Number(v.compressedSizeBytes) : null,
            bitrate: v.bitrate ? Number(v.bitrate) : null
        }));
        res.json(mappedVideos);
    } catch (err) {
        console.error('Error fetching videos:', err);
        res.status(500).json({ error: 'Failed to fetch videos' });
    }
});

// Server-side paginated endpoint for LibraryDetail
app.get('/api/libraries/:id/videos', async (req, res) => {
    try {
        const { id } = req.params;
        const page = parseInt(req.query.page as string) || 1;
        const limit = parseInt(req.query.limit as string) || 50;
        const sortBy = (req.query.sortBy as string) || 'filename';
        const sortOrder = (req.query.sortOrder as string) === 'desc' ? 'desc' : 'asc';
        
        const search = req.query.search as string;
        const status = req.query.status as string;
        const codec = req.query.codec as string;
        const isCompressedStr = req.query.isCompressed as string;

        const where: any = { libraryId: id };

        if (search) {
            where.filename = { contains: search };
        }
        if (status && status !== 'all') {
            where.status = status;
        }
        if (codec && codec !== 'all') {
            where.videoCodec = codec;
        }
        if (isCompressedStr === 'true') {
            where.compressedSizeBytes = { not: null };
        } else if (isCompressedStr === 'false') {
            where.compressedSizeBytes = null;
        }

        const skip = (page - 1) * limit;

        const[total, videos] = await prisma.$transaction([
            prisma.video.count({ where }),
            prisma.video.findMany({
                where,
                orderBy: { [sortBy]: sortOrder },
                skip,
                take: limit
            })
        ]);

        const mappedVideos = videos.map(v => ({
            ...v,
            originalSizeBytes: Number(v.originalSizeBytes),
            compressedSizeBytes: v.compressedSizeBytes ? Number(v.compressedSizeBytes) : null,
            bitrate: v.bitrate ? Number(v.bitrate) : null
        }));

        res.json({
            data: mappedVideos,
            total,
            page,
            totalPages: Math.ceil(total / limit)
        });
    } catch (err) {
        console.error('Error fetching library videos:', err);
        res.status(500).json({ error: 'Failed to fetch library videos' });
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

app.get('/api/fs/list', (req, res) => {
    const dir = (req.query.path as string) || '/';
    try {
        const targetPath = path.resolve(dir);
        const files = fs.readdirSync(targetPath, { withFileTypes: true });
        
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
    try {
        await scanQueue.add('scan-library', { libraryId: id });
        res.json({ status: 'queued', message: 'Scan job added to queue' });
    } catch (err) {
        console.error(`Error queuing scan for library ${id}:`, err);
        res.status(500).json({ error: 'Failed to queue scan' });
    }
});

const publicPath = path.resolve('/app/public');
app.use(express.static(publicPath));

app.get('*', (req, res) => {
    res.sendFile(path.join(publicPath, 'index.html'));
});

app.listen(PORT, () => {
    console.log(`PEF Server listening on port ${PORT}`);
});