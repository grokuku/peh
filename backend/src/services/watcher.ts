import fs from 'fs';
import path from 'path';
import { prisma } from '../config/prisma';
import { scanQueue } from '../queue/engine';

const SUPPORTED_EXTENSIONS = ['.mkv', '.mp4', '.mov', '.avi', '.m2ts'];
const DEBOUNCE_MS = 4000;

interface WatchedLibrary {
    watcher: fs.FSWatcher;
    pendingPaths: Set<string>;
    timer: NodeJS.Timeout | null;
    path: string;
}

const watchers = new Map<string, WatchedLibrary>();

function isSupportedFile(filePath: string): boolean {
    return SUPPORTED_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
}

function scheduleFlush(libraryId: string): void {
    const entry = watchers.get(libraryId);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(async () => {
        entry.timer = null;
        const paths = Array.from(entry.pendingPaths);
        entry.pendingPaths.clear();
        if (paths.length === 0) return;
        try {
            await scanQueue.add('scan-library', { libraryId, paths });
            console.log(`[Watcher] Library ${libraryId}: ${paths.length} changed path(s) queued for targeted scan`);
        } catch (err) {
            console.error(`[Watcher] Failed to enqueue targeted scan for library ${libraryId}:`, err);
        }
    }, DEBOUNCE_MS);
}

export function startLibraryWatcher(library: { id: string; name: string; path: string }): void {
    stopLibraryWatcher(library.id);
    try {
        const watcher = fs.watch(library.path, { recursive: true }, (_eventType, filename) => {
            if (!filename) return;
            const rel = String(filename);
            const fullPath = path.isAbsolute(rel) ? rel : path.join(library.path, rel);
            if (!isSupportedFile(fullPath)) return;
            const entry = watchers.get(library.id);
            if (!entry) return;
            entry.pendingPaths.add(fullPath);
            scheduleFlush(library.id);
        });
        watcher.on('error', (err) => {
            console.error(`[Watcher] Error watching ${library.path} (${library.id}):`, err);
        });
        watchers.set(library.id, {
            watcher,
            pendingPaths: new Set(),
            timer: null,
            path: library.path,
        });
        console.log(`[Watcher] Watching ${library.path} for library "${library.name}" (${library.id})`);
    } catch (err) {
        console.error(`[Watcher] Cannot watch ${library.path} for library ${library.id}:`, err);
    }
}

export function stopLibraryWatcher(libraryId: string): void {
    const entry = watchers.get(libraryId);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    try {
        entry.watcher.close();
    } catch {
        // ignore
    }
    watchers.delete(libraryId);
    console.log(`[Watcher] Stopped watching library ${libraryId}`);
}

/** Align running watchers with the `watchFs` flag of a library (after create/update). */
export async function refreshLibraryWatcher(libraryId: string): Promise<void> {
    try {
        const library = await prisma.library.findUnique({ where: { id: libraryId }, select: { id: true, name: true, path: true, watchFs: true } });
        if (!library) {
            stopLibraryWatcher(libraryId);
            return;
        }
        if (library.watchFs) startLibraryWatcher(library);
        else stopLibraryWatcher(libraryId);
    } catch (err) {
        console.error('[Watcher] refreshLibraryWatcher failed:', err);
    }
}

/** Start watchers for all watchFs-enabled libraries, stop stale ones (startup). */
export async function syncWatchers(): Promise<void> {
    try {
        const libraries = await prisma.library.findMany({
            where: { watchFs: true },
            select: { id: true, name: true, path: true },
        });
        const enabledIds = new Set(libraries.map((l) => l.id));
        for (const id of Array.from(watchers.keys())) {
            if (!enabledIds.has(id)) stopLibraryWatcher(id);
        }
        for (const lib of libraries) {
            const existing = watchers.get(lib.id);
            if (existing && existing.path !== lib.path) {
                startLibraryWatcher(lib);
            } else if (!existing) {
                startLibraryWatcher(lib);
            }
        }
    } catch (err) {
        console.error('[Watcher] syncWatchers failed:', err);
    }
}
