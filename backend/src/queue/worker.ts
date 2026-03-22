import { Worker, Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import { XMLParser } from 'fast-xml-parser';

const execAsync = promisify(exec);
const prisma = new PrismaClient();
const xmlParser = new XMLParser();

const SUPPORTED_EXTENSIONS =['.mkv', '.mp4', '.mov', '.avi', '.m2ts'];

async function fileExists(filePath: string): Promise<boolean> {
    try {
        await fs.access(filePath, constants.F_OK);
        return true;
    } catch {
        return false;
    }
}

async function walkDir(dir: string): Promise<string[]> {
    let results: string[] =[];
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

const scanWorker = new Worker('library-scan', async (job: Job) => {
    const { libraryId } = job.data;
    console.log(`[Worker] Starting scan for library ID: ${libraryId}`);

    try {
        const library = await prisma.library.findUnique({ where: { id: libraryId } });
        if (!library) throw new Error(`Library with id ${libraryId} not found`);

        const videoFiles = await walkDir(library.path);
        console.log(`[Worker] Found ${videoFiles.length} video files.`);

        let newCount = 0;

        for (const filePath of videoFiles) {
            const existingVideo = await prisma.video.findUnique({
                where: { absolutePath: filePath }
            });

            if (existingVideo) continue; // Skip if already in DB

            const stats = await fs.stat(filePath);
            const fileDir = path.dirname(filePath);
            const fileNameNoExt = path.parse(filePath).name;
            
            // 1. Base data
            let videoData: any = {
                filename: path.basename(filePath),
                absolutePath: filePath,
                lastModified: stats.mtime,
                originalSizeBytes: BigInt(stats.size),
                status: 'UNTESTED',
                libraryId: library.id
            };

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

            // 3. FFprobe (Technical details)
            try {
                const { stdout } = await execAsync(`ffprobe -v error -select_streams v:0 -show_entries stream=width,height,codec_name -show_entries format=duration,bit_rate -of json "${filePath}"`);
                const probeData = JSON.parse(stdout);
                
                if (probeData.streams && probeData.streams.length > 0) {
                    const stream = probeData.streams[0];
                    videoData.width = stream.width;
                    videoData.height = stream.height;
                    videoData.videoCodec = stream.codec_name;
                }
                if (probeData.format) {
                    videoData.duration = probeData.format.duration ? parseFloat(probeData.format.duration) : null;
                    videoData.bitrate = probeData.format.bit_rate ? parseInt(probeData.format.bit_rate) : null;
                }
            } catch (err) {
                console.warn(`[Worker] Failed to run ffprobe for ${filePath}`);
            }

            // 4. Pouille Encoder Stats (Compression status)
            try {
                const pouilleContainer = process.env.POUILLE_CONTAINER_NAME || 'Pouille-encoder';
                // We execute `stats` command via docker exec. This requires docker to be installed in the container and the socket mounted.
                const { stdout } = await execAsync(`docker exec ${pouilleContainer} stats "${filePath}"`);
                
                if (stdout.includes('Nb. Encode:   1')) {
                    // File has been compressed! The current file size is the compressed size.
                    videoData.compressedSizeBytes = BigInt(stats.size);
                    // The original size is lost unless we parse the "From: XX GBi" string, 
                    // but for now, we mark it as encoded by setting compressedSizeBytes.
                }
            } catch (err) {
                // Container might be unreachable or file not processed. Normal behavior.
            }

            // Save to Database
            await prisma.video.create({ data: videoData });
            newCount++;
        }

        console.log(`[Worker] Scan complete for ${library.name}. Added ${newCount} new videos.`);
        return { scannedFiles: videoFiles.length, newlyAdded: newCount };

    } catch (error) {
        console.error(`[Worker] Error scanning library ${libraryId}:`, error);
        throw error;
    }
}, {
    connection: { host: 'pef-redis', port: 6379 }
});

scanWorker.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job?.id} failed with error:`, err);
});

console.log('[Worker] Library scan worker initialized and listening.');