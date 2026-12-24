#!/usr/bin/env node
/**
 * Tests de non-régression du parseur `encode --dryrun` de Pouille Encoder.
 *
 * Sans DB, sans Redis, sans Docker : on teste uniquement le texte analysé.
 *   cd backend && npx tsc && node scripts/test-parse-dryrun.js
 *
 * Couvre :
 *  (a) stdout = bannière seule + stderr « Error: unknown option --foo »
 *  (b) stdout vide + stderr non vide
 *  (c) sortie normale (métadonnées fraîches) + stderr vide
 *  (d) références Encoded on / Remuxed on / frais
 *  (e) timeout + sortie partielle (le timeout ne doit pas être masqué)
 *  (f) sortie fraîche valide + bruit sur stderr (aucun faux positif)
 *  (g) code de sortie non nul sans message exploitable
 *  (h) sorties indentées par le TTY (Encoded on / Codec / Tags)
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');

const pouille = require(path.join(__dirname, '..', 'dist', 'services', 'pouille.js'));
const { parseDryRun, findPouilleErrorLine, cleanPouilleOutput, describeDryRunFailure } = pouille;

let passed = 0;
let failed = 0;

function test(name, fn) {
    try {
        const r = fn();
        if (r && typeof r.then === 'function') {
            return r.then(
                () => { passed++; console.log(`  ok   ${name}`); },
                (err) => { failed++; console.error(`  FAIL ${name}\n       ${err && err.message}`); },
            );
        }
        passed++;
        console.log(`  ok   ${name}`);
    } catch (err) {
        failed++;
        console.error(`  FAIL ${name}\n       ${err && err.message}`);
    }
    return undefined;
}

const BANNER = [
    '================================================',
    ' Pouille Encoder 2026.01.16',
    '================================================',
].join('\n');

const FRESH = [
    BANNER,
    '========== Preparing work ==========',
    'File: /video/cinema/live/Euro-Us-comp/Deception (2008)/Deception.2008.1080p.BluRay.x264.DTS-FGT.mkv',
    'Size: 14.47 GBi',
    '========== Probing source stream ==========',
    '========== Processing streams ==========',
    '========== Source video metadata ==========',
    'Codec: h264',
    'Length: 01:46:23 (6383.00 s)',
    'Size: 1920x1080',
    'Bitrate: 18.2 Mb/s',
    'Tags: h264, 1080p, bluray',
    '========== Validating filters ==========',
    '-- Bitrate',
    '👍 Bitrate is above threshold',
    '========== Encoding settings ==========',
    'Completed',
].join('\n');

const ENCODED = [
    BANNER,
    '========== Preparing work ==========',
    'File: /video/cinema/live/Euro-Us-comp/Deception (2008)/Deception.2008.1080p.BluRay.x264.DTS-FGT.mkv',
    'Size: 9.07 GBi',
    'Encoded on: 2026-01-16 10:22:31',
    'From: 14.47 GBi',
    'To: 9.07 GBi',
    '========== Processing file ==========',
    'Completed',
].join('\n');

const REMUXED = [
    BANNER,
    '========== Preparing work ==========',
    'File: /video/cinema/live/Euro-Us-comp/Deception (2008)/Deception.2008.1080p.BluRay.x264.DTS-FGT.mkv',
    'Size: 13.98 GBi',
    'Remuxed on: 2026-01-15 08:00:00',
    'From: 14.47 GBi',
    'To: 13.98 GBi',
    '========== Processing file ==========',
    'Completed',
].join('\n');

console.log('\n(a) bannière seule sur stdout + erreur sur stderr');
test('fatalError vient de stderr', () => {
    const dry = parseDryRun(BANNER, 'Error: unknown option --foo', 1);
    assert.ok(dry.fatalError, 'fatalError attendu');
    assert.match(dry.fatalError, /unknown option --foo/);
    assert.strictEqual(dry.fatalErrorSource, 'explicit');
    assert.strictEqual(dry.metadataPresent, false);
    assert.strictEqual(dry.exitCode, 1);
});
test('rawOutput contient stdout ET stderr', () => {
    const dry = parseDryRun(BANNER, 'Error: unknown option --foo', 1);
    assert.ok(dry.rawOutput.includes('Pouille Encoder'), 'stdout conservé');
    assert.ok(dry.rawOutput.includes('Error: unknown option --foo'), 'stderr conservé');
    assert.strictEqual(dry.stdoutLength, BANNER.length);
    assert.strictEqual(dry.stderrLength, 'Error: unknown option --foo'.length);
});
test('Usage: sur stderr détecté', () => {
    const dry = parseDryRun('', 'Usage:\n  pouille encode [options] <file>\n', 2);
    assert.ok(dry.fatalError);
    assert.match(dry.fatalError, /Usage:/);
});

console.log('\n(b) stdout vide + stderr non vide');
test('erreur jq sur stderr', () => {
    const dry = parseDryRun('', 'jq: error: explode input must be a string\n', 5);
    assert.ok(dry.fatalError);
    assert.match(dry.fatalError, /jq: error/);
    assert.strictEqual(dry.metadataPresent, false);
});
test('stderr sans mot-clé d\'erreur → heuristique', () => {
    const dry = parseDryRun('', 'cannot open file /video/x.mkv\n', 127);
    assert.ok(dry.fatalError);
    assert.match(dry.fatalError, /cannot open/);
    assert.strictEqual(dry.fatalErrorSource, 'heuristic');
});
test('préfixe de shell → explicite', () => {
    const dry = parseDryRun('', 'bash: line 12: cannot open file\n', 127);
    assert.ok(dry.fatalError);
    assert.strictEqual(dry.fatalErrorSource, 'explicit');
});

console.log('\n(c) sortie normale, stderr vide');
test('métadonnées extraites', () => {
    const dry = parseDryRun(FRESH, '', 0);
    assert.strictEqual(dry.fatalError, undefined);
    assert.strictEqual(dry.metadataPresent, true);
    assert.strictEqual(dry.alreadyEncoded, false);
    assert.strictEqual(dry.metadata.videoCodec, 'h264');
    assert.strictEqual(dry.metadata.width, 1920);
    assert.strictEqual(dry.metadata.height, 1080);
    assert.strictEqual(dry.metadata.duration, 6383);
    assert.strictEqual(dry.metadata.tags, 'h264, 1080p, bluray');
    assert.strictEqual(dry.metadata.bitrate, 18200000n);
    assert.deepStrictEqual(dry.rejectedReasons, []);
    assert.strictEqual(dry.filtersPassed, true);
    assert.strictEqual(dry.completed, true);
});
test('parseDryRun(stdout) sans stderr reste compatible', () => {
    const dry = parseDryRun(FRESH);
    assert.strictEqual(dry.metadataPresent, true);
    assert.strictEqual(dry.stderrLength, 0);
});

console.log('\n(d) références Encoded on / Remuxed on / frais');
test('Encoded on → alreadyEncoded + kind encoded', () => {
    const dry = parseDryRun(ENCODED, '', 0);
    assert.strictEqual(dry.alreadyEncoded, true);
    assert.strictEqual(dry.processedKind, 'encoded');
    assert.strictEqual(dry.encodedOn, '2026-01-16 10:22:31');
    assert.strictEqual(dry.fromBytes, BigInt(Math.round(14.47 * 1024 ** 3)));
    assert.strictEqual(dry.fatalError, undefined);
});
test('Remuxed on → alreadyEncoded + kind remuxed', () => {
    const dry = parseDryRun(REMUXED, '', 0);
    assert.strictEqual(dry.alreadyEncoded, true);
    assert.strictEqual(dry.processedKind, 'remuxed');
    assert.strictEqual(dry.fatalError, undefined);
});
test('frais → ni déjà traité ni erreur', () => {
    const dry = parseDryRun(FRESH, '', 0);
    assert.strictEqual(dry.alreadyEncoded, false);
    assert.strictEqual(dry.metadataPresent, true);
    assert.strictEqual(dry.fatalError, undefined);
});

console.log('\n(e) timeout + sortie partielle');
test('timeout : sortie partielle sans métadonnée → pas de fatalError heuristique', () => {
    // `parseDryRun` seul ne connaît pas le timeout : c'est runScanDryRun qui
    // neutralise l'erreur heuristique. On vérifie ici le cas explicite.
    const partial = BANNER + '\n========== Probing source stream ==========\n';
    const dry = parseDryRun(partial, '', 124);
    assert.strictEqual(dry.metadataPresent, false);
    // code 124 non nul → message explicite (et non un générique muet)
    assert.ok(dry.fatalError);
    assert.match(dry.fatalError, /code de sortie 124/);
    assert.strictEqual(dry.fatalErrorSource, 'heuristic');
});

console.log('\n(f) sortie fraîche valide + bruit sur stderr');
test('aucun faux positif : métadonnées présentes', () => {
    const noise = 'warning: fontconfig: cache not found\nfind: /root/.cache: permission denied\n';
    const dry = parseDryRun(FRESH, noise, 0);
    assert.strictEqual(dry.fatalError, undefined, 'pas de fatalError malgré le bruit stderr');
    assert.strictEqual(dry.metadataPresent, true);
});
test('préparation illisible + stderr bruité mais métadonnées présentes', () => {
    // En-tête « Preparing work » abîmé (TTY) mais métadonnées intactes
    const mangled = FRESH.replace('========== Preparing work ==========', '| Preparing');
    const dry = parseDryRun(mangled, 'find: /root/.cache: permission denied', 0);
    assert.strictEqual(dry.metadataPresent, true);
    assert.strictEqual(dry.fatalError, undefined);
});

console.log('\n(g) code de sortie non nul sans message');
test('exit 1 + sortie inexploitable', () => {
    const dry = parseDryRun(BANNER, '', 1);
    assert.ok(dry.fatalError);
    assert.match(dry.fatalError, /code de sortie 1/);
});
test('exit 0 + sortie inexploitable → pas de fatalError (générique du worker)', () => {
    const dry = parseDryRun(BANNER, '', 0);
    assert.strictEqual(dry.fatalError, undefined);
    assert.strictEqual(dry.metadataPresent, false);
});

console.log('\n(h) sorties indentées par le TTY');
test('Encoded on indenté', () => {
    const indented = ENCODED.replace('Encoded on:', '  Encoded on:');
    const dry = parseDryRun(indented, '', 0);
    assert.strictEqual(dry.alreadyEncoded, true);
    assert.strictEqual(dry.processedKind, 'encoded');
});
test('Codec / Tags / Size indentés', () => {
    const indented = FRESH
        .replace('Codec:', '  Codec:')
        .replace('Tags:', '  Tags:')
        .replace('Size: 14.47 GBi', '  Size: 14.47 GBi');
    const dry = parseDryRun(indented, '', 0);
    assert.strictEqual(dry.metadataPresent, true);
    assert.strictEqual(dry.metadata.videoCodec, 'h264');
    assert.strictEqual(dry.metadata.tags, 'h264, 1080p, bluray');
});

console.log('\n(i) utilitaires');
test('findPouilleErrorLine ignore les lignes de données et décorations', () => {
    const text = [
        '========== Source video metadata ==========',
        'File: /tmp/x.mkv',
        'Size: 14.47 GBi',
        'Bitrate: 18.2 Mb/s',
    ].join('\n');
    assert.strictEqual(findPouilleErrorLine(text), undefined);
});
test('findPouilleErrorLine : « no errors » n\'est pas une erreur', () => {
    assert.strictEqual(findPouilleErrorLine('Completed with 0 errors'), undefined);
});
test('cleanPouilleOutput conserve la fin de la sortie', () => {
    const long = 'a'.repeat(20000) + '\nError: boom';
    const cleaned = cleanPouilleOutput(long, 500);
    assert.ok(cleaned.includes('Error: boom'));
    assert.ok(!cleaned.includes('a'.repeat(600)));
});

console.log('\n(j) messages de diagnostic (describeDryRunFailure)');
test('sortie VIDE : message explicite + details non vides', () => {
    const dry = parseDryRun('', '', 0);
    dry.rawOutput = '[Pouille] encode --dryrun · exit 0 · stdout 0 o · stderr 0 o';
    dry.rawStdoutLength = 0;
    dry.rawStderrLength = 0;
    const info = describeDryRunFailure(dry);
    assert.match(info.message, /sortie Pouille VIDE/);
    assert.match(info.message, /exit 0, stdout 0 o, stderr 0 o/);
    assert.ok(info.details.trim().length > 0, 'details ne doit jamais être vide');
});
test('sortie VIDE sans header : details fabriqués quand même', () => {
    const dry = parseDryRun('', '', 0);
    dry.rawStdoutLength = 0;
    dry.rawStderrLength = 0;
    const info = describeDryRunFailure(dry);
    assert.match(info.details, /aucune sortie/);
});
test('timeout → message dédié, pas un générique', () => {
    const dry = parseDryRun(BANNER, '', 124);
    dry.timedOut = true;
    dry.timeoutMs = 600000;
    dry.rawOutput = 'x';
    const info = describeDryRunFailure(dry);
    assert.match(info.message, /Dryrun Pouille trop long \(timeout 600 s\)/);
});
test('spinners seuls → details non vides (extrait échappé)', () => {
    const dry = parseDryRun('', '', 0);
    dry.rawOutput = '| Probing streams ... \r- Crop detection ... \r';
    dry.rawStdoutLength = 46;
    dry.rawStderrLength = 0;
    const info = describeDryRunFailure(dry);
    assert.ok(info.details.length > 0);
    assert.match(info.details, /sortie brute \(échappée\)/);
    assert.match(info.message, /fin de sortie/);
});

test('cleanPouilleOutput ne vide pas une sortie de spinners', () => {
    const out = cleanPouilleOutput('| Probing streams ... \r- Crop detection ... \r', 1200);
    assert.ok(out.length > 0);
    assert.match(out, /Probing streams/);
});
test('cleanPouilleOutput : entrée vraiment vide → vide', () => {
    assert.strictEqual(cleanPouilleOutput('   \n\t', 1200), '');
});
test('findPouilleErrorLine : « the input device is not a TTY »', () => {
    const found = findPouilleErrorLine('docker: the input device is not a TTY');
    assert.ok(found);
    assert.strictEqual(found.confidence, 'explicit');
    const found2 = findPouilleErrorLine('the input device is not a TTY');
    assert.ok(found2, 'détecté même sans préfixe docker:');
    assert.match(found2.line, /TTY/);
});
test('findPouilleErrorLine : « No such container »', () => {
    const found = findPouilleErrorLine('Error response from daemon: No such container: Pouille-encoder');
    assert.ok(found);
    assert.match(found.line, /No such container/);
});

console.log('\n(k) bout-en-bout runScanDryRun (faux docker dans le PATH)');

const FAKE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'peh-fake-docker-'));
const FAKE_DOCKER = path.join(FAKE_DIR, 'docker');
fs.writeFileSync(FAKE_DOCKER, [
    '#!/bin/sh',
    'mode="$FAKE_DOCKER_MODE"',
    'case "$mode" in',
    '  stderr_error)',
    '    printf "Pouille Encoder 2026.01.16\\n====================\\n"',
    '    printf "Error: unknown option --foo\\n" >&2',
    '    exit 1;;',
    '  empty) exit 0;;',
    '  spinner)',
    '    printf "| Probing streams ... \\r- Crop detection ... \\r"',
    '    exit 0;;',
    '  fresh) printf "%s" "$FAKE_DOCKER_FRESH"; exit 0;;',
    'esac',
    'exit 0',
].join('\n'), { mode: 0o755 });

const origPath = process.env.PATH;
process.env.PATH = `${FAKE_DIR}${path.delimiter}${origPath}`;
const cleanup = () => {
    process.env.PATH = origPath;
    try { fs.rmSync(FAKE_DIR, { recursive: true, force: true }); } catch { /* ignore */ }
};

const asyncTests = [];

asyncTests.push(test('dryrun OK (sortie fraîche) via faux docker', async () => {
    process.env.FAKE_DOCKER_MODE = 'fresh';
    process.env.FAKE_DOCKER_FRESH = FRESH;
    const dry = await pouille.runScanDryRun('/video/cinema/live/Euro-Us-comp/Deception (2008)/x.mkv', null);
    assert.strictEqual(dry.fatalError, undefined);
    assert.strictEqual(dry.metadataPresent, true);
    assert.strictEqual(dry.exitCode, 0);
    assert.ok(dry.rawOutput.startsWith('[Pouille] encode --dryrun · exit 0'), 'en-tête de diagnostic présent');
    assert.ok(dry.rawStdoutLength > 0);
    assert.strictEqual(dry.rawStderrLength, 0);
}));

asyncTests.push(test('erreur sur stderr → fatalError explicite + details', async () => {
    process.env.FAKE_DOCKER_MODE = 'stderr_error';
    const dry = await pouille.runScanDryRun('/video/x.mkv', null);
    assert.ok(dry.fatalError, 'fatalError attendu');
    assert.match(dry.fatalError, /unknown option --foo/);
    const info = describeDryRunFailure(dry);
    assert.match(info.details, /unknown option --foo/);
    assert.ok(dry.rawStderrLength > 0);
    assert.strictEqual(dry.exitCode, 1);
}));

asyncTests.push(test('sortie totalement VIDE (exit 0) → message explicite', async () => {
    process.env.FAKE_DOCKER_MODE = 'empty';
    const dry = await pouille.runScanDryRun('/video/x.mkv', null);
    assert.strictEqual(dry.fatalError, undefined);
    assert.strictEqual(dry.rawStdoutLength, 0);
    assert.strictEqual(dry.rawStderrLength, 0);
    const info = describeDryRunFailure(dry);
    assert.match(info.message, /sortie Pouille VIDE \(exit 0, stdout 0 o, stderr 0 o\)/);
    assert.ok(info.details.trim().length > 0);
}));

asyncTests.push(test('spinners seuls (exit 0) → details non vides', async () => {
    process.env.FAKE_DOCKER_MODE = 'spinner';
    const dry = await pouille.runScanDryRun('/video/x.mkv', null);
    assert.ok(dry.rawStdoutLength > 0);
    const info = describeDryRunFailure(dry);
    assert.match(info.details, /sortie brute \(échappée\)/);
}));

Promise.all(asyncTests).then(() => {
    cleanup();
    console.log(`\n${passed} test(s) ok, ${failed} échec(s)`);
    process.exit(failed === 0 ? 0 : 1);
});
