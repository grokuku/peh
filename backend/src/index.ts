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
    connection: { host: 'pef-redis', port: 6379 } 
});

app.use(express.json());

app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', message: 'PEF Backend is running' });
});

// --- Libraries CRUD ---
app.get('/api/libraries', async (req, res) => {
    try {
        const libs = await prisma.library.findMany();
        const parsedLibs = libs.map(l => ({
            ...l,
            profileIds: JSON.parse(l.profileIds)
        }));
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
        res.json({ ...lib, profileIds: JSON.parse(lib.profileIds) });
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
app.get('/api/videos', async (req, res) => {
    try {
        const videos = await prisma.video.findMany();
        const mappedVideos = videos.map(v => ({
            ...v,
            originalSizeBytes: Number(v.originalSizeBytes),
            compressedSizeBytes: v.compressedSizeBytes ? Number(v.compressedSizeBytes) : null
        }));
        res.json(mappedVideos);
    } catch (err) {
        console.error('Error fetching videos:', err);
        res.status(500).json({ error: 'Failed to fetch videos' });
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