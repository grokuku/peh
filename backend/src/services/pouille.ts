import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

export const POUILLE_CONTAINER = process.env.POUILLE_CONTAINER_NAME || 'Pouille-encoder';

/**
 * Nettoie la sortie de Pouille des codes ANSI/TTY.
 *
 * IMPORTANT : les `\r` ne sont JAMAIS supprimés mais convertis en `\n`.
 * Pouille tourne dans un TTY (`docker exec -t`) : les lignes de progression
 * sont réécrites sur place avec `\r`, et les en-têtes de section peuvent être
 * terminés par `\r`. Supprimer les `\r` collait spinner et en-tête sur une
 * seule ligne (« | Probing streams ...========== Source video metadata ===== »)
 * et faisait échouer silencieusement la détection des sections.
 */
export function stripAnsi(s: string): string {
    return String(s ?? '')
        // Séquences CSI (couleurs, effacement, curseur) : ESC [ … lettre.
        .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
        // Mêmes séquences privées (`[?25l`, `[?12l`, `[?25h`) parfois déjà
        // amputées de leur ESC par `docker exec` : elles ne commencent pas par
        // une lettre et ne doivent pas rester collées devant un en-tête.
        .replace(/\[\?[0-9;]*[a-zA-Z]/g, '')
        // Titres de fenêtre / OSC, jeux de caractères, modes clavier.
        .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
        .replace(/\x1b[()][A-Za-z0-9]/g, '')
        .replace(/\x1b[=>]/g, '')
        // `\r` = séparateur de ligne (TTY), pas un caractère à jeter.
        .replace(/\r\n?/g, '\n');
}

/**
 * Nettoie la sortie brute de Pouille (spinners/progress "Probing streams ...",
 * "Crop detection ...", doublons) et garde la FIN du log (la plus utile pour
 * le diagnostic), sur `maxChars` caractères.
 */
export function cleanPouilleOutput(raw: string, maxChars = 12000): string {
    // Normalisation AVANT découpage : `\r` devient `\n` (voir stripAnsi).
    const segments = stripAnsi(String(raw ?? '')).split('\n');
    const out: string[] = [];
    // Préfixe de spinner — retiré du début de ligne (le reste est conservé :
    // une ligne de progression peut être collée devant un en-tête de section).
    const spinnerRe = /^(?:[|/\\-]\s*)?(?:Probing streams|Crop detection|Scanning streams|Extracting streams?|Checking file integrity)\b[^=]*(?:\.\.\.|…)\s*/;
    for (const seg of segments) {
        const line = seg.replace(spinnerRe, '').trim();
        if (!line) continue;
        if (/^[|/\\-\s.]+$/.test(line)) continue;
        if (out.length && out[out.length - 1] === line) continue;
        out.push(line);
    }
    const cleaned = out.join('\n');
    if (cleaned.length <= maxChars) return cleaned;
    return '[… début tronqué …]\n' + cleaned.slice(cleaned.length - maxChars);
}

export interface PouilleRunResult {
    stdout: string;
    stderr: string;
    rawStdout: string;
    rawStderr: string;
    exitCode: number;
    timedOut: boolean;
}

/**
 * Run a Pouille Encoder command inside its Docker container.
 * -t + TERM=xterm are required by Pouille (tput/stty); ANSI codes are stripped.
 * Pouille usually exits 0 even on logical errors → callers must inspect stdout.
 */
export async function runPouille(args: string[], timeoutMs = 120_000): Promise<PouilleRunResult> {
    const dockerArgs = ['exec', '-t', '-e', 'TERM=xterm', POUILLE_CONTAINER, ...args];
    try {
        const { stdout, stderr } = await execFileAsync('docker', dockerArgs, {
            timeout: timeoutMs,
            maxBuffer: 32 * 1024 * 1024,
        });
        return { stdout: stripAnsi(stdout), stderr: stripAnsi(stderr), rawStdout: String(stdout), rawStderr: String(stderr), exitCode: 0, timedOut: false };
    } catch (err: any) {
        const rawStdout = String(err?.stdout ?? '');
        const rawStderr = String(err?.stderr ?? '');
        const stdout = stripAnsi(rawStdout);
        const stderr = stripAnsi(rawStderr);
        const timedOut = !!err?.killed || err?.signal === 'SIGTERM';
        // Un timeout sans aucune sortie reste un timeout : le caller doit
        // pouvoir le distinguer d'une erreur de lancement de docker.
        if (!stdout && !stderr && !timedOut) {
            throw new Error(err?.message || 'Pouille command failed');
        }
        return {
            stdout,
            stderr,
            rawStdout,
            rawStderr,
            exitCode: timedOut ? 124 : (typeof err?.code === 'number' ? err.code : 1),
            timedOut,
        };
    }
}

// ─── Parsing des tailles / débits ────────────────────────────────────────────

const BINARY_MULTIPLIERS: Record<string, number> = {
    K: 1024,
    M: 1024 ** 2,
    G: 1024 ** 3,
    T: 1024 ** 4,
    P: 1024 ** 5,
};

function parseBinarySize(value: string, unit: string): number | undefined {
    const v = parseFloat(value.replace(/,/g, ''));
    if (isNaN(v)) return undefined;
    const u = (unit || '').trim().toUpperCase();
    const prefix = u.charAt(0);
    const mult = BINARY_MULTIPLIERS[prefix] ?? 1;
    return v * mult;
}

// "57.99 GBi" / "21.25 GBi" / "14.47 MBi"
function parseSizeMatch(text: string, label: string): bigint | undefined {
    const re = new RegExp(`${label}:\\s+([\\d.,]+)\\s*([KMGTP]?)(?:B|i|Bi|B?i)?`, 'i');
    const m = text.match(re);
    if (!m) return undefined;
    const bytes = parseBinarySize(m[1], m[2]);
    if (bytes === undefined) return undefined;
    return BigInt(Math.round(bytes));
}

export interface PouilleStats {
    nbEncode: number;
    nbRemux: number;
    fromBytes?: bigint;
    toBytes?: bigint;
}

/**
 * Parse `Pouille-encoder stats <file>` output.
 *   Nb. Encode:   1                           Nb. Remux:    0
 *   From:         41.69 GBi                   To:           9.07 GBi
 */
export function parsePouilleStats(stdout: string): PouilleStats {
    const nbEncode = parseInt(stdout.match(/Nb\. Encode:\s+(\d+)/i)?.[1] ?? '0', 10) || 0;
    const nbRemux = parseInt(stdout.match(/Nb\. Remux:\s+(\d+)/i)?.[1] ?? '0', 10) || 0;
    return {
        nbEncode,
        nbRemux,
        fromBytes: parseSizeMatch(stdout, 'From'),
        toBytes: parseSizeMatch(stdout, 'To'),
    };
}

// ─── Parsing du dryrun `encode --dryrun` ─────────────────────────────────────

export interface PouilleMetadata {
    sizeBytes?: bigint;
    duration?: number;
    width?: number;
    height?: number;
    videoCodec?: string;
    bitrate?: bigint;
    title?: string;
    tags?: string;
}

export interface PouilleDryRun {
    fatalError?: string;
    alreadyEncoded: boolean;
    /** encoded = Encoded on…, remuxed = Remuxed on… */
    processedKind?: 'encoded' | 'remuxed';
    encodedOn?: string;
    fromBytes?: bigint;
    toBytes?: bigint;
    metadata: PouilleMetadata;
    metadataPresent: boolean;
    filtersChecked: boolean;
    filtersPassed: boolean;
    passedReasons: string[];
    rejectedReasons: string[];
    wouldEncode: boolean;
    wouldRemux: boolean;
    skipped: boolean;
    completed: boolean;
    /** Le dryrun a dépassé le timeout (sortie partielle — pas une erreur Pouille). */
    timedOut: boolean;
    /** Timeout appliqué (ms), pour le message d'erreur. */
    timeoutMs?: number;
    /** Sortie brute (pour l'historique d'erreurs). */
    rawOutput: string;
}

/**
 * Extrait le contenu d'une section `========== <title> ==========`.
 *
 * Tolérant : l'en-tête est cherché n'importe où sur la ligne (un spinner TTY
 * ou un préfixe de curseur peut le précéder), le contenu peut commencer sur
 * la même ligne, et la section se termine au prochain en-tête `=====`.
 */
function extractSection(stdout: string, title: string): string | null {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // En-tête = au moins DEUX `=` de chaque côté (les vrais en-têtes en ont 10).
    const headerRe = new RegExp(`={2,}[ \\t]*${escaped}[ \\t]*={2,}`);
    const m = headerRe.exec(stdout);
    if (!m) return null;
    const after = stdout.slice(m.index + m[0].length);
    // Saut du seul retour à la ligne terminant l'en-tête (s'il existe) : le
    // contenu reste intact si l'en-tête est collé à sa première ligne.
    const body = after.replace(/^[ \t]*\n/, '');
    const next = body.search(/(?:^|\n)[^\n]*?={2,}[ \t]*[^=\n]+[ \t]*={2,}/);
    return next === -1 ? body : body.slice(0, next);
}

function parseBitrateLine(section: string): bigint | undefined {
    const m = section.match(/Bitrate:\s+([\d.,]+)\s*([KMG]?b\/s)/i);
    if (!m) return undefined;
    const v = parseFloat(m[1].replace(/,/g, ''));
    if (isNaN(v)) return undefined;
    const mult = m[2].toLowerCase().startsWith('g') ? 1_000_000_000
        : m[2].toLowerCase().startsWith('m') ? 1_000_000
            : 1_000;
    return BigInt(Math.round(v * mult));
}

/**
 * Parse the output of `encode --dryrun [options] <file>`.
 *
 * Observed structure (Pouille Encoder 2026.01.16):
 *   ========== Preparing work ==========   → File / Size / Encoded on / From / To (if already encoded)
 *   ========== Probing source stream ======
 *   ========== Processing streams =========
 *   ========== Source video metadata ====== → Codec / Length / Size (WxH) / Bitrate / Tags
 *   ========== Validating filters ========= → 👍 / 👎 messages
 *   ========== Encoding settings ========== → would encode
 *   ========== Remux file ================= → would remux (filter failure fallback)
 *   ========== Processing file ============
 *   Skipped / Completed (preceded by a random emoji — never parse the emoji)
 */
export function parseDryRun(stdout: string): PouilleDryRun {
    const safeStdout = String(stdout ?? '');
    try {
        return parseDryRunUnsafe(safeStdout);
    } catch (err) {
        // Filet de sécurité : une exception de parsing ne doit JAMAIS remonter
        // dans le worker (elle mettrait le fichier — et toute la bibliothèque —
        // en ERROR sans message exploitable).
        return {
            fatalError: `Sortie Pouille illisible (analyse impossible) : ${err instanceof Error ? err.message : String(err)}`,
            alreadyEncoded: false,
            metadata: {},
            metadataPresent: false,
            filtersChecked: false,
            filtersPassed: false,
            passedReasons: [],
            rejectedReasons: [],
            wouldEncode: false,
            wouldRemux: false,
            skipped: false,
            completed: false,
            timedOut: false,
            rawOutput: safeStdout,
        };
    }
}

function parseDryRunUnsafe(stdout: string): PouilleDryRun {
    const result: PouilleDryRun = {
        alreadyEncoded: false,
        metadata: {},
        metadataPresent: false,
        filtersChecked: false,
        filtersPassed: true,
        passedReasons: [],
        rejectedReasons: [],
        wouldEncode: false,
        wouldRemux: false,
        skipped: false,
        completed: false,
        timedOut: false,
        rawOutput: stdout,
    };

    const preparing = extractSection(stdout, 'Preparing work');
    const hasFileLine = !!(preparing && /^File:\s+/m.test(preparing));

    // Fatal error (Pouille exits 0 even on "File not found")
    const notFound = stdout.match(/^Error[^\n]*File not found[^\n]*$/mi);
    if (notFound) {
        result.fatalError = notFound[0].trim();
    } else if (!hasFileLine) {
        const errLine = stdout
            .split('\n')
            .map((l) => l.trim())
            .find((l) => /^Error\b/.test(l));
        if (errLine) result.fatalError = errLine;
    }

    if (preparing) {
        result.fromBytes = parseSizeMatch(preparing, 'From');
        result.toBytes = parseSizeMatch(preparing, 'To');
        // Fichier déjà traité par Pouille : soit encodé (`Encoded on:`), soit
        // seulement remuxé (`Remuxed on:` — cas d'un remux seul ou d'un
        // fallback après échec de filtre/ratio).
        const processedOnMatch = preparing.match(/^(?:Encoded|Remuxed) on:\s*(.+)$/m);
        if (processedOnMatch) {
            result.alreadyEncoded = true;
            result.encodedOn = processedOnMatch[1].trim();
            result.processedKind = processedOnMatch[0].trim().toLowerCase().startsWith('remuxed') ? 'remuxed' : 'encoded';
        }
    }

    // Repli : si la section « Preparing work » n'a pas pu être extraite
    // (en-tête abîmé par le TTY), le statut « déjà traité » est cherché dans
    // toute la sortie. Sans ce repli, un fichier déjà encodé/remuxé repartirait
    // en « Réponse Pouille illisible » alors que son statut est bien présent.
    if (!result.alreadyEncoded && !preparing) {
        const fallbackOnMatch = stdout.match(/^(?:Encoded|Remuxed) on:\s*(.+)$/m);
        if (fallbackOnMatch) {
            result.alreadyEncoded = true;
            result.encodedOn = fallbackOnMatch[1].trim();
            result.processedKind = fallbackOnMatch[0].trim().toLowerCase().startsWith('remuxed') ? 'remuxed' : 'encoded';
            result.fromBytes = parseSizeMatch(stdout, 'From');
            result.toBytes = parseSizeMatch(stdout, 'To');
        }
    }

    // ── Source video metadata ────────────────────────────────────────────────
    const metaSection = extractSection(stdout, 'Source video metadata');
    if (metaSection) {
        result.metadataPresent = true;
        const meta: PouilleMetadata = {};

        const lenM = metaSection.match(/Length:\s+[^\n]*?\(([\d.]+)\s*s\)/);
        if (lenM) meta.duration = parseFloat(lenM[1]);

        const resM = metaSection.match(/^\s*Size:\s+(\d{2,5})x(\d{2,5})/m);
        if (resM) {
            meta.width = parseInt(resM[1], 10);
            meta.height = parseInt(resM[2], 10);
        }

        const codecM = metaSection.match(/^Codec:\s+([A-Za-z0-9_-]+)/m);
        if (codecM) meta.videoCodec = codecM[1].toLowerCase();

        meta.bitrate = parseBitrateLine(metaSection);

        const tagsM = metaSection.match(/^Tags:\s+(.+)$/m);
        if (tagsM) meta.tags = tagsM[1].trim();

        const fileSizeM = metaSection.match(/^Size:\s+([\d.,]+)\s*([KMGTP]?)(?:B|i|Bi|B?i)?$/m);
        if (fileSizeM) {
            const bytes = parseBinarySize(fileSizeM[1], fileSizeM[2]);
            if (bytes !== undefined) meta.sizeBytes = BigInt(Math.round(bytes));
        }

        const titleM = stdout.match(/^Title:\s+(.+)$/m);
        if (titleM) meta.title = titleM[1].trim();

        result.metadata = meta;
    }

    // ── Filters ──────────────────────────────────────────────────────────────
    const filterSection = extractSection(stdout, 'Validating filters');
    if (filterSection) {
        let current = '';
        for (const rawLine of filterSection.split('\n')) {
            const line = rawLine.trim();
            if (!line) continue;
            const sub = line.match(/^--\s+(.+)$/);
            if (sub) {
                current = sub[1].trim();
                continue;
            }
            if (line.includes('👍') || line.includes('👎')) {
                result.filtersChecked = true;
                const passed = line.includes('👍');
                const msg = line.replace(/^.*?(?:👍|👎)\s*/, '').trim();
                const full = current ? `${current} : ${msg}` : msg;
                if (passed) result.passedReasons.push(full);
                else result.rejectedReasons.push(full);
            }
        }
    }
    result.filtersPassed = result.rejectedReasons.length === 0;

    // Échec réel sans métadonnées (ex. « Error: jq: ... explode input must be a
    // string » ou terminaison « Failed ») : remonter le message exact au lieu
    // d'un générique « réponse illisible ».
    if (!result.metadataPresent && !result.alreadyEncoded && !result.fatalError) {
        const errLine = stdout
            .split('\n')
            .map((l) => l.trim())
            .find((l) => /^Error\b/.test(l));
        if (errLine) {
            result.fatalError = errLine;
        } else if (/\bFailed\s*$/m.test(stdout)) {
            result.fatalError = 'Pouille : traitement échoué (Failed)';
        }
    }

    // ── Verdict ──────────────────────────────────────────────────────────────
    // Non ancré au début de ligne : un spinner TTY peut précéder l'en-tête.
    const hasEncodingSettings = /=+\s*Encoding settings\s*=+/.test(stdout);
    const hasRemuxSection = /=+\s*Remux file\s*=+/.test(stdout);
    result.wouldRemux = hasRemuxSection;
    result.wouldEncode = !result.fatalError && !result.alreadyEncoded && result.filtersPassed && hasEncodingSettings;
    result.skipped = /\bSkipped\s*$/m.test(stdout);
    result.completed = /\bCompleted\s*$/m.test(stdout);

    return result;
}

export interface ScanProfileFlags {
    brBracket?: string | null;
    tagFilter?: string | null;
    maxGrowthRatio?: number | null;
}

/**
 * Timeout du dryrun de scan. La sonde (probe) + détection de crop peut être
 * très longue sur un gros fichier ou un partage réseau lent (shfs) : 180 s
 * était trop court et produisait une sortie partielle sans métadonnées,
 * remontée à tort comme « Réponse Pouille illisible ».
 */
const SCAN_DRYRUN_TIMEOUT_MS = Number(process.env.POUILLE_SCAN_TIMEOUT_MS) > 0
    ? Number(process.env.POUILLE_SCAN_TIMEOUT_MS)
    : 600_000;

/**
 * Run `encode --dryrun` for a file (with optional profile filters).
 * For scan dry-runs we always disable the remux fallback so a filter failure
 * is a clean "Skipped" verdict instead of a remux simulation.
 */
export async function runScanDryRun(
    filePath: string,
    profile?: ScanProfileFlags | null,
    opts?: { forceEncode?: boolean; timeoutMs?: number },
): Promise<PouilleDryRun> {
    const args = ['encode', '--dryrun', '--no-filter-remux', '--no-growth-remux'];
    if (opts?.forceEncode) args.push('-f');
    if (profile) {
        if (profile.brBracket) args.push('--br-bracket', profile.brBracket);
        if (profile.tagFilter) args.push('--tag-filter', profile.tagFilter);
        if (profile.maxGrowthRatio != null) args.push('--max-growth-ratio', String(profile.maxGrowthRatio));
    }
    args.push(filePath);
    const timeoutMs = opts?.timeoutMs ?? SCAN_DRYRUN_TIMEOUT_MS;
    const res = await runPouille(args, timeoutMs);
    const dry = parseDryRun(res.stdout);
    dry.timedOut = res.timedOut;
    dry.timeoutMs = timeoutMs;
    return dry;
}

/** Run `stats <file>` and parse it (already processed? before/after sizes). */
export async function runStats(filePath: string, timeoutMs = 60_000): Promise<PouilleStats> {
    const res = await runPouille(['stats', filePath], timeoutMs);
    return parsePouilleStats(res.stdout);
}

/**
 * Vide les dossiers de backup Pouille (contenu uniquement, pas le dossier).
 * Restreint par sécurité à des chemins sous /mnt/.
 */
export async function clearPouilleBackup(dirs: string[] = ['/mnt/backup']): Promise<{ deleted: number; dirs: string[] }> {
    const safeDirs = Array.from(new Set(dirs.filter((d) => /^\/mnt\/[A-Za-z0-9._/-]+$/.test(d) && !d.includes('..'))));
    if (safeDirs.length === 0) safeDirs.push('/mnt/backup');

    const quoted = safeDirs.map((d) => `'${d}'`).join(' ');
    const script = `count=0; for d in ${quoted}; do if [ -d "$d" ]; then n=$(ls -A "$d" 2>/dev/null | wc -l); count=$((count + n)); rm -rf -- "$d"/* "$d"/.[!.]* "$d"/..?* 2>/dev/null || true; fi; done; echo "$count"`;

    const res = await runPouille(['sh', '-c', script], 10 * 60 * 1000);
    if (res.exitCode !== 0 && res.exitCode !== 1) {
        throw new Error(`clear backup failed (exit ${res.exitCode})${res.stderr ? ': ' + res.stderr.slice(0, 500) : ''}`);
    }
    const firstInt = res.stdout.match(/^\s*(\d+)\s*$/m);
    const deleted = firstInt ? parseInt(firstInt[1], 10) : 0;
    return { deleted, dirs: safeDirs };
}
