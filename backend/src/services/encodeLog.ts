/**
 * Hub en mémoire des sorties d'encodage Pouille (pour le suivi en direct SSE).
 * Un buffer par vidéo, nettoyé des codes ANSI et des lignes de progression,
 * plus un flux d'évènements pour les abonnés SSE.
 */

export type EncodeLogEvent =
    | { type: 'log'; text: string }
    | { type: 'status'; text: string }
    | { type: 'done'; status: string };

type Listener = (event: EncodeLogEvent) => void;

interface LogState {
    text: string;
    pending: string;
    done: boolean;
    status: string | null;
    listeners: Set<Listener>;
    lastStatus: string;
    lastStatusAt: number;
}

const logs = new Map<string, LogState>();
const MAX_TEXT = 200_000;

const ANSI_RE = /\x1b\[[0-9;?]*[a-zA-Z]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g;
const SPINNER_RE = /^(?:[|/\\-]\s*)?(?:Probing streams|Crop detection|Scanning streams|Extracting streams?|Checking file integrity|Building|Sorting|Multiplexing)\b.*(?:\.\.\.|…)/;

function isUsefulLine(line: string): boolean {
    if (!line) return false;
    if (SPINNER_RE.test(line)) return false;
    if (/^[|/\\-\s.]+$/.test(line)) return false;
    return true;
}

export function beginEncodeLog(videoId: string): void {
    // Un nouveau job remplace l'état précédent ; les abonnés éventuels sont clôturés.
    const old = logs.get(videoId);
    if (old) {
        for (const l of old.listeners) {
            try { l({ type: 'done', status: 'replaced' }); } catch { /* ignore */ }
        }
    }
    logs.set(videoId, {
        text: '',
        pending: '',
        done: false,
        status: null,
        listeners: new Set(),
        lastStatus: '',
        lastStatusAt: 0,
    });
}

export function appendEncodeLog(videoId: string, chunk: string): void {
    const st = logs.get(videoId);
    if (!st) return;

    const cleanedChunk = String(chunk).replace(ANSI_RE, '');
    st.pending += cleanedChunk;

    const newLines: string[] = [];
    let idx: number;
    while ((idx = st.pending.indexOf('\n')) >= 0) {
        let line = st.pending.slice(0, idx);
        st.pending = st.pending.slice(idx + 1);
        // CRLF : le \r final est un terminateur, pas un écrasement de ligne
        if (line.endsWith('\r')) line = line.slice(0, -1);
        const cr = line.lastIndexOf('\r');
        if (cr >= 0) line = line.slice(cr + 1);
        line = line.replace(/\r/g, '').replace(/\s+$/, '');
        if (isUsefulLine(line)) newLines.push(line);
    }

    // Dans le segment en cours (sans \n), un \r écrase le début de la ligne
    const crIdx = st.pending.lastIndexOf('\r');
    if (crIdx >= 0) st.pending = st.pending.slice(crIdx + 1);
    if (st.pending.length > 8192) st.pending = st.pending.slice(-8192);

    if (newLines.length > 0) {
        const text = newLines.join('\n') + '\n';
        st.text += text;
        if (st.text.length > MAX_TEXT) st.text = st.text.slice(st.text.length - MAX_TEXT);
        for (const l of st.listeners) {
            try { l({ type: 'log', text }); } catch { /* ignore */ }
        }
    }

    // Ligne de statut/progression courante (throttlée à ~2/s)
    const pendingClean = st.pending.replace(/\r/g, '').trim();
    if (pendingClean && isUsefulLine(pendingClean)) {
        const now = Date.now();
        const statusText = pendingClean.slice(-240);
        if (statusText !== st.lastStatus || now - st.lastStatusAt > 1000) {
            if (now - st.lastStatusAt > 400) {
                st.lastStatus = statusText;
                st.lastStatusAt = now;
                for (const l of st.listeners) {
                    try { l({ type: 'status', text: statusText }); } catch { /* ignore */ }
                }
            }
        }
    }
}

export function finishEncodeLog(videoId: string, status: 'done' | 'error' = 'done'): void {
    const st = logs.get(videoId);
    if (!st) return;

    const rest = st.pending.replace(/\r/g, '').trim();
    if (rest && isUsefulLine(rest)) {
        const text = rest + '\n';
        st.text += text;
        for (const l of st.listeners) {
            try { l({ type: 'log', text }); } catch { /* ignore */ }
        }
    }
    st.pending = '';
    st.done = true;
    st.status = status;
    for (const l of st.listeners) {
        try { l({ type: 'done', status }); } catch { /* ignore */ }
    }
    st.listeners.clear();
}

export function getEncodeLogSnapshot(videoId: string): { text: string; done: boolean; status: string | null } | null {
    const st = logs.get(videoId);
    if (!st) return null;
    return { text: st.text, done: st.done, status: st.status };
}

export function subscribeEncodeLog(videoId: string, listener: Listener): () => void {
    const st = logs.get(videoId);
    if (!st) return () => {};
    if (st.done) {
        listener({ type: 'done', status: st.status || 'done' });
        return () => {};
    }
    st.listeners.add(listener);
    return () => { st.listeners.delete(listener); };
}

export function hasEncodeLog(videoId: string): boolean {
    return logs.has(videoId);
}
