# Project Context: PEH — Pouille Encoder Helper

## 1. Project Description

**PEH (Pouille Encoder Helper)** is a video library management application that automates and supervises video compression via **Pouille Encoder** running in a Docker container. The app defines **compression profiles** (rules based on duration, resolution, size, bitrate, tags) and scans **libraries** (server folders) to identify and enqueue videos for processing.

The interface provides real-time encoding monitoring, global statistics (space saved, compression ratio), and scheduling controls. Designed as a monolith capable of handling massive libraries (> 80,000 videos).

## 2. Technical Stack

* **Architecture**: Monolith — Node.js backend serves the React frontend from the same container.
* **Frontend**: React 19 (TSX), TypeScript, Vite 7, Tailwind CSS, shadcn/ui (Radix), Lucide-React icons.
* **Backend**: Node.js, Express, TypeScript.
* **Database**: SQLite via **Prisma ORM** (BigInt fields for file sizes/bitrates).
* **Queue**: BullMQ + Redis (`peh-redis`) for scan and encode jobs.
* **Video Processing**: FFmpeg/ffprobe for metadata, **fast-xml-parser** for NFO files.
* **Containerization**: Multi-stage Docker build (Debian Bookworm-slim), `docker.io` CLI for `docker exec` into the Pouille Encoder container.

## 3. Project Structure

```
/workspace/
├── .gitignore
├── context.md                # This file
├── docker-compose.yml        # peh-app + peh-redis
├── Dockerfile                # Multi-stage monolith build
├── app/                      # React Frontend
│   ├── index.html
│   ├── package.json
│   ├── tailwind.config.js
│   ├── components.json
│   └── src/
│       ├── App.tsx           # Router, exports Page type
│       ├── main.tsx
│       ├── index.css
│       ├── components/
│       │   ├── Layout.tsx    # Sidebar navigation (FR labels)
│       │   ├── FileBrowser.tsx
│       │   └── pages/
│       │       ├── Dashboard.tsx        # Global stats + quick actions
│       │       ├── Libraries.tsx        # Library cards with per-library stats
│       │       ├── LibraryDetail.tsx    # Paginated table, filters, bulk actions
│       │       ├── Profiles.tsx         # Compression profiles CRUD
│       │       ├── Settings.tsx         # Global settings (concurrency, rate, schedule)
│       │       └── EncodingMonitor.tsx  # Real-time job tracking
│       ├── hooks/
│       │   └── useAppState.ts           # Global state: libraries, profiles, stats
│       ├── types/
│       │   └── index.ts
│       └── lib/
│           └── utils.ts                 # formatSize (handles BigInt), cn()
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── prisma/
│   │   └── schema.prisma    # Video, Library, CompressionProfile, GlobalSettings
│   └── src/
│       ├── index.ts          # Express API (all routes)
│       ├── config/
│       │   └── prisma.ts     # Singleton PrismaClient
│       ├── services/
│       │   ├── scanner.ts    # Directory scanner
│       │   ├── prober.ts     # FFprobe wrapper
│       │   ├── matcher.ts    # Profile matching engine
│       │   └── docker.ts     # Pouille encode command builder + executor
│       └── queue/
│           ├── engine.ts     # BullMQ encode queue, worker, concurrency control
│           └── worker.ts     # Scan worker (NFO → ffprobe → Pouille stats)
└── data/                     # Persistent volumes (peh.db, redis)
```

## 4. Key Architecture Decisions

* **Singleton PrismaClient** (`config/prisma.ts`) — prevents connection pool exhaustion.
* **BigInt serialization**: All BigInt fields serialized as strings via `serializeBigInt()` in API responses.
* **Shell injection prevention**: `execFile` with argument arrays everywhere (never `exec` with string interpolation).
* **`docker exec -t -e TERM=xterm`**: Required for Pouille Encoder's `tput`/`stty` calls. Output has ANSI codes stripped after capture.
* **BullMQ jobId dedup**: `encode-${videoId}` for O(1) lookup; failed jobs removed before re-enqueue.
* **Settings singleton**: `GlobalSettings` upsert with `id: '__singleton__'`.
* **Path traversal protection**: `resolved.startsWith(root + path.sep)` on filesystem browser.
* **Batch queries**: `/api/jobs` uses `findMany` + `Map` instead of N+1 per-job queries.

## 5. API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Health check |
| GET/PUT | `/api/settings` | Global settings singleton |
| GET/POST | `/api/profiles` | List/create profiles |
| PUT/DELETE | `/api/profiles/:id` | Update/delete profile |
| GET/POST/PUT/DELETE | `/api/libraries` | Library CRUD |
| GET | `/api/libraries/:id/videos` | Paginated videos (server-side sort/filter) |
| GET | `/api/libraries/:id/stats` | Per-library status counts + total size |
| GET | `/api/libraries/stats` | All-library status aggregation |
| POST | `/api/libraries/:id/scan` | Enqueue scan job |
| POST | `/api/libraries/:id/match` | Re-run matcher on library |
| GET | `/api/stats` | Global stats (status counts, space saved) |
| GET | `/api/videos` | Legacy limited video list (max 100) |
| POST | `/api/videos/override-bulk` | Bulk status override (BYPASSED/FORCE_COMPRESS) |
| POST | `/api/videos/:id/override` | Single video status override |
| POST | `/api/encode/enqueue` | Enqueue all pending videos |
| GET | `/api/jobs/status` | Active/failed/completed counts |
| GET | `/api/jobs` | Detailed job list with video metadata |
| GET | `/api/fs/list` | Filesystem browser (restricted to FS_ROOT) |

## 6. Video Status Machine

| Status | Meaning |
|--------|---------|
| `UNTESTED` | File detected, metadata not yet read |
| `SIZE_OK` | Metadata read, no profile matched (no action needed) |
| `SHOULD_COMPRESS` | Matches a profile, ready to encode |
| `COMPRESSING` | Currently being encoded |
| `BYPASSED` | Manually excluded by user |
| `FORCE_COMPRESS` | Manually forced by user |
| `ERROR` | Scan or encoding failure |

## 7. Prisma Schema Highlights

* **Video**: `originalSizeBytes` (BigInt), `compressedSizeBytes` (BigInt nullable), `sizeBeforeEncode`, `sizeAfterEncode`, `bitrate` (BigInt), `lastEncodeOutput` (String), `encodeError` (String), plus codec/resolution/duration/NFO fields.
* **Library**: `profileIds` (JSON string array), `path`, `autoScan`, `scanInterval`.
* **CompressionProfile**: All Pouille Encoder flags (`encoder`, `container`, `videoCQ`, `videoMaxRate`, `brBracket`, `tagFilter`, language filters, boolean flags).
* **GlobalSettings**: Single row (`id: '__singleton__'`), `maxConcurrentJobs`, `maxJobsPerHour`, `scheduleWindow` (JSON).

## 8. Pouille Encoder Reference

Container: `Pouille-encoder`
Invoked via: `docker exec -t -e TERM=xterm Pouille-encoder <command> [args]`

Key commands:
* `encode [options] infile` — Encode a video file
* `stats file|infolder` — Report encoding stats (Nb. Encode, Original/Encoded size, Space Saved)
* `restore file|infolder` — Restore from backup
* `remux file|infolder` — Remux/extract tracks

Key encode flags: `--dryrun`, `-f`/`--force-encode`, `--encoder`, `--container`, `--cq`, `--max-bitrate`, `--br-bracket`, `--tag-filter`, `--default-language`, `--unknown-language`, `--original-language`, `--audio-filter`, `--text-filter`, `--no-crop`, `--clean-force-flag`, `--no-streams-rename`, `--no-backup`, `--max-growth-ratio`.

## 9. Frontend Navigation (French)

| Page Key | Label | Component |
|----------|-------|-----------|
| `dashboard` | Tableau de bord | Dashboard.tsx |
| `libraries` | Bibliothèques | Libraries.tsx |
| `library-detail` | (dynamique) | LibraryDetail.tsx |
| `profiles` | Profils | Profiles.tsx |
| `settings` | Paramètres | Settings.tsx |
| `encoding` | Encodage | EncodingMonitor.tsx |

App title: **Pouille Encoder Helper**

## 10. Operational Notes

* **Reset DB**: `docker compose down -v`
* **Rebuild**: `docker compose build --no-cache`
* **Schema changes**: Auto-applied on startup via `npx prisma db push` in docker-compose command.
* **Redis**: `peh-redis` container, host auto-detected via `REDIS_HOST` env var (defaults to `peh-redis`).
* **Container prefix**: `peh-` for all Docker resources.

---

# 11. Code Audit Report (Bug Hunt & Inconsistencies)

> Audit performed on the full codebase (frontend + backend + infra + docs).
> Findings are sorted by severity: **CRITICAL** → **MAJOR** → **MINOR** → **DOCS/CONTEXT**.

## A. CRITICAL — Bugs that break or silently disable features

### A1. `maxJobsPerHour` setting is dead code (never applied)
- **Where**: `backend/src/queue/engine.ts` — `encodeQueue` is created without a `limiter` option.
- **What**: The `GlobalSettings.maxJobsPerHour` field is stored in DB, validated by Zod, editable in the Settings UI, but **never passed to BullMQ**. The setting has zero effect on the queue.
- **Fix**: Add `limiter: { max: maxJobsPerHour, duration: 3600_000 }` to the Queue options, or re-create the queue when the setting changes.

### A2. `scheduleWindow` is never enforced (no pause/resume scheduler)
- **Where**: `backend/src/queue/engine.ts` — no cron job or interval checks the schedule window.
- **What**: The Settings UI lets users define a time window (e.g. 22:00–08:00) and claims "Les jobs en attente seront mis en pause en dehors de la fenêtre active", but **the backend never calls `queue.pause()` / `queue.resume()`** based on the window. Encoding runs 24/7 regardless of the setting.
- **Fix**: Add a `setInterval` (e.g. every 60s) in `engine.ts` that compares current time to `scheduleWindow` and pauses/resumes the queue.

### A3. `autoScan` / `scanInterval` are dead settings (no scheduler)
- **Where**: `backend/src/queue/worker.ts` / `engine.ts` — no repeatable BullMQ job or cron triggers periodic scans.
- **What**: Libraries have `autoScan: boolean` and `scanInterval: number` fields, editable in the Libraries UI, but **no automatic scan is ever scheduled**. Only manual `POST /api/libraries/:id/scan` works.
- **Fix**: Add a BullMQ repeatable job or a cron that iterates `autoScan=true` libraries every `scanInterval` minutes and enqueues a scan.

### A4. `npx prisma db push` at startup — Prisma not installed in prod image
- **Where**: `docker-compose.yml` command: `sh -c "npx prisma db push && node dist/index.js"`; `Dockerfile` runs `npm install --omit=dev` (Prisma is in `devDependencies`).
- **What**: `prisma` CLI is absent from the final image. `npx prisma` downloads it from npm at **every container start**, requiring internet access and adding ~10–30s startup latency. If npm registry is unreachable, the container fails to start.
- **Fix**: Either move `prisma` to `dependencies` (or a dedicated `prisma` dep), or copy the prisma binary from the builder stage, or run `prisma db push` at build time.

### A5. Scan worker missing `removeOnComplete` / `removeOnFail` — Redis memory leak
- **Where**: `backend/src/queue/worker.ts` — `new Worker('library-scan', ...)` is created without `defaultJobOptions`.
- **What**: Unlike the encode queue (which has `removeOnComplete: { count: 1000 }` and `removeOnFail: { age: 86400 }`), the scan worker **never cleans up completed/failed jobs**. They accumulate in Redis indefinitely. Over months of auto-scanning, Redis memory grows unbounded.
- **Fix**: Add `defaultJobOptions` to the scan Queue (created in `/api/libraries/:id/scan`), or configure the worker with the same cleanup options.

### A6. Matcher runs on UNTESTED videos with cleared metadata → false matches
- **Where**: `backend/src/queue/worker.ts` lines where a changed file is reset to `UNTESTED` with `duration: null, height: null, bitrate: null, ...`, then `matchLibraryVideos(library.id)` is called at the end of the scan.
- **What**: The matcher queries `status in ['UNTESTED', 'SHOULD_COMPRESS']`. For a file whose size changed, metadata was cleared (all null) but status is `UNTESTED`. The matcher's criteria checks are **fail-open** (e.g. `if (videoHeight != null && videoHeight < min)` — skipped when null). This means a video with unknown resolution/bitrate/duration can match a profile that requires "min 720p" or "bitrate > 10000 kbps", because the checks are silently skipped.
- **Fix**: Either (a) re-probe the video before matching (run ffprobe inline for reset videos too), or (b) make the matcher **fail-closed** when metadata is null (treat null as "doesn't match" instead of "skip check").

### A7. Bypass reason collected in UI but never sent to backend
- **Where**: `app/src/components/pages/LibraryDetail.tsx` — "Dialogue Exclusion" collects `bypassReason` in an Input, but the `onSetOverrideBulk` call only sends `{ videoIds, status }`. The backend `videoOverrideBulkSchema` doesn't accept a `reason` field.
- **What**: User types a reason ("Qualité déjà optimale"), clicks Confirm — the reason is silently discarded. The dialog closes without the reason being persisted or even sent.
- **Fix**: Either add a `reason` field to the schema/DB and send it, or remove the reason input from the UI to avoid misleading the user.

## B. MAJOR — Functional issues & design flaws

### B1. `forceEncode` profile flag overrides ALL matching criteria
- **Where**: `backend/src/services/matcher.ts` — `if (profile.forceEncode) { matches = true; }` at the end of the per-profile loop.
- **What**: When `forceEncode` is enabled, the profile matches **every video** regardless of duration/resolution/size/bitrate/tag criteria. The criteria set in the UI are silently ignored. This is surprising behavior — a user might set `minResolution: 1080` + `forceEncode: true` expecting "force-encode 1080p videos only", but gets "force-encode everything".
- **Fix**: Either document this clearly, or apply criteria first and only use `forceEncode` as a CLI flag (not a match-overrides-everything switch).

### B2. Race condition: DELETE video while encode job is active
- **Where**: `backend/src/index.ts` — `DELETE /api/videos/:id` calls `encodeQueue.remove(`encode-${id}`)`, then `prisma.video.delete()`.
- **What**: `Queue.remove()` does **not** stop an actively-running job. If the encode job is currently executing (status `COMPRESSING`), it continues running in the Pouille container. When it finishes, `executeEncodeJob` tries to `prisma.video.update()` on a deleted video → Prisma throws "Record not found" → job marked as failed. Meanwhile, the encode may have modified the file on disk.
- **Fix**: Before deleting, check if the video is `COMPRESSING` and either block deletion or abort the active job (BullMQ doesn't support aborting, but you can at least refuse the delete with a 409).

### B3. `enqueueSingleVideo` / `enqueueVideosForEncoding` don't check for active jobs
- **Where**: `backend/src/queue/engine.ts` — `encodeQueue.remove(jobId)` before re-adding.
- **What**: Same as B2 — removing a job that's currently active doesn't stop it. Re-enqueuing creates a duplicate job while the original is still running. Two concurrent encodes of the same file = corruption risk.
- **Fix**: Check `getActive()` before removing/re-adding, or use BullMQ's `Queue.obliterate()` / job locks.

### B4. BigInt precision loss in `/api/stats`
- **Where**: `backend/src/index.ts` — `Number(sizeAgg._sum.originalSizeBytes)` and `Number((savedAgg._sum.originalSizeBytes || 0n) - (savedAgg._sum.compressedSizeBytes || 0n))`.
- **What**: Converting BigInt to `Number` loses precision for values > 2^53 (~9 PB). The rest of the API serializes BigInt as strings (via `serializeBigInt`), but `/api/stats` and `/api/libraries/:id/stats` use `Number()`. Inconsistent strategy. For very large libraries this produces incorrect totals.
- **Fix**: Use `serializeBigInt()` / `.toString()` for all BigInt fields in stats endpoints, and update the frontend types to accept `string | number`.

### B5. No `type` (ENCODE/REMUX) selector in Profiles UI
- **Where**: `app/src/components/pages/Profiles.tsx` — the form has no input for the `type` field. `emptyDefault` hardcodes `type: 'ENCODE'`.
- **What**: Users cannot create REMUX profiles through the UI. The `type` field exists in the schema, in the Zod validation, and in `buildEncodeArgs`, but the UI never lets you choose it.
- **Fix**: Add a Select dropdown for ENCODE/REMUX in the profile form.

### B6. `app.get('*')` returns index.html for undefined `/api/*` routes
- **Where**: `backend/src/index.ts` — catch-all route at the end.
- **What**: A request to `GET /api/typo-endpoint` returns the React `index.html` with status 200, instead of a JSON 404. This confuses API consumers and makes debugging harder (the response looks like a successful API call but contains HTML).
- **Fix**: Add an explicit `/api/*` 404 handler before the catch-all: `app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }))`.

### B7. Ephemeral BullMQ Queue created on every scan request
- **Where**: `backend/src/index.ts` — `POST /api/libraries/:id/scan` creates `new scanQueue('library-scan', ...)` inline, adds a job, then `q.close()`.
- **What**: Every scan request opens and closes a new Redis connection. While `close()` cleans up, this is wasteful and could leak connections under load. It also means the scan queue's `defaultJobOptions` can't be set once at init time (related to A5).
- **Fix**: Create a singleton `scanQueue` in `engine.ts` alongside `encodeQueue`, export it, and reuse it.

## C. MINOR — Code quality, UX, maintenance

### C1. Double import of `engine.ts` in `index.ts`
```ts
import { setEncodeConcurrency, ... } from './queue/engine';
import './queue/worker';
import './queue/engine';  // ← redundant side-effect import
```
The named import already triggers module evaluation. The second side-effect import is unnecessary.

### C2. `require()` in `worker.ts` instead of `import`
- `const { enqueueVideosForEncoding } = require('../queue/engine');` inside the scan worker function. There's no circular dependency that justifies this. Should be a top-level `import`.

### C3. Frontend i18n inconsistency — mixed French/English
- `Libraries.tsx`: "Libraries", "Manage source folders...", "New Library", "Pending", "Compressed", "Bypassed", "Assigned profiles", "Auto Scan", "Are you sure you want to delete this library?"
- `Profiles.tsx`: "Compression Profiles", "New Profile", "No profiles yet", "Matching criteria", "Encoder settings", "Are you sure you want to delete this profile?"
- The rest of the app (Dashboard, LibraryDetail, Settings, Layout, EncodingMonitor) is in French.
- **context.md §9 says "Frontend Navigation (French)"** — inconsistent.

### C4. CQ validation mismatch: frontend max=30, backend max=51
- `Profiles.tsx`: `<Input type="number" min={10} max={30} ...>` and label "CQ (quality factor, 10-30)".
- `backend/src/index.ts`: `z.number().int().min(10).max(51)`.
- A user could bypass the frontend max and submit CQ=51 via API, but the UI prevents it. Either align the limits or document the discrepancy.

### C5. "Réinclure" button actually sets FORCE_COMPRESS (misleading label)
- `LibraryDetail.tsx` bulk action: the "Réinclure" (re-include) button calls `onSetOverrideBulk([...], 'FORCE_COMPRESS')`. This doesn't just un-bypass the video — it **forces** it to be encoded. A user expecting "remove from bypass list" gets "immediately encode".
- The single-video dropdown has the same issue: "Réinclure" → `FORCE_COMPRESS`.

### C6. `getProfileById` defined but never used
- `useAppState.ts` exports `getProfileById` but no component consumes it. Dead code.

### C7. `lastScan` field in frontend `Library` type doesn't exist in schema
- `app/src/types/index.ts`: `lastScan?: Date;` — the Prisma `Library` model has no `lastScan` field. Harmless but misleading.

### C8. 24-hour encode timeout
- `docker.ts`: `timeout: 24 * 60 * 60 * 1000` (24h). A hung encode blocks the worker slot for a full day before timing out. For very large files this might be intentional, but there's no progress reporting to detect a hang.

### C9. `progress` field in jobs API is always 0
- `executeEncodeJob` never calls `job.updateProgress()`. The `/api/jobs` endpoint returns `progress: 0` for all jobs. The EncodingMonitor UI doesn't show a progress bar, so this is consistent but the field is useless.

### C10. `kimi-plugin-inspect-react` in build config
- `app/vite.config.ts` uses `inspectAttr()` from `kimi-plugin-inspect-react` (a dev/inspection tool), but it's active in the production Vite build too. This is a development-only tool that shouldn't run in production builds.

### C11. `app/package.json` name is "my-app"
- Should be "peh-frontend" or similar. Cosmetic but reflects scaffolding leftover.

### C12. `libc6` installed redundantly in Dockerfile
- `node:22-slim` is Debian-based and already has libc6. `apt-get install -y ... libc6 ...` is a no-op.

### C13. `nginx.conf` is dead code
- The file exists in the repo root but is never referenced by `Dockerfile` or `docker-compose.yml`. The backend serves static files via Express directly. The nginx config is unused and misleading (suggests an nginx deployment that doesn't exist).

### C14. `FileBrowser` useEffect has empty dependency array
- `useEffect(() => { fetchPath(currentPath); }, [])` — only runs on mount. If `initialPath` prop changes while mounted, it won't re-fetch. Currently harmless since the dialog remounts the component, but fragile.

### C15. `restoreVideo` doesn't clear `matchedProfileId`
- After restore, the video keeps its old `matchedProfileId`. Not a bug per se (the profile is still valid), but if the library's profile list changed since the original encode, the stale `matchedProfileId` could point to a profile that's no longer assigned.

## D. DOCS / CONTEXT — Inconsistencies between context.md / BACKEND_SPECS.md and the actual code

### D1. `scheduleWindow` type mismatch
- **context.md §7** and **BACKEND_SPECS.md §2.1**: `scheduleWindow: boolean[][]` (7 days × 24 hours matrix).
- **Actual code**: `scheduleWindow: String` (JSON) containing `{ enabled: boolean, startTime: string, endTime: string }`.
- The Settings UI implements the start/end time version, not the 7×24 matrix. **The docs describe a feature that was never implemented** (or was replaced).

### D2. Prisma field names wrong in context.md
- **context.md §7**: "Video: `sizeBeforeEncode`, `sizeAfterEncode`".
- **Actual schema**: `originalSizeBytes`, `compressedSizeBytes`. No `sizeBeforeEncode`/`sizeAfterEncode` fields exist.

### D3. `scanner.ts` and `prober.ts` don't exist
- **context.md §3** and **BACKEND_SPECS.md §5**: list `services/scanner.ts` (Phase 1) and `services/prober.ts` (Phase 2).
- **Actual structure**: only `services/matcher.ts` and `services/docker.ts`. Scanning and probing are combined in `queue/worker.ts`.

### D4. `models/` and `routes/` directories don't exist
- **BACKEND_SPECS.md §5**: describes `src/models/` and `src/routes/`.
- **Actual**: all routes are in `src/index.ts`; no models directory (Prisma schema replaces them).

### D5. `fluent-ffmpeg` not used
- **context.md §2**: "FFmpeg/ffprobe for metadata, `fast-xml-parser` for NFO files."
- **BACKEND_SPECS.md §1**: "Metadata Parser: `fluent-ffmpeg` (ffprobe wrapper)".
- **Actual**: `fluent-ffmpeg` is NOT in `backend/package.json`. The worker calls `ffprobe` directly via `child_process.execFile`. Only `fast-xml-parser` is used.

### D6. `docker exec -u 99:100` not used
- **BACKEND_SPECS.md §3 Phase 5**: `docker exec -u 99:100 -t Pouille-encoder /bin/bash -c "..."`.
- **Actual code**: `docker exec -t -e TERM=xterm Pouille-encoder <args>` — no `-u 99:100`, no `/bin/bash -c` (uses `execFile` with arg array directly).

### D7. `data/` volume path mismatch
- **context.md §3**: `data/ # Persistent volumes (peh.db, redis)`.
- **docker-compose.yml**: `./data/app:/app/data` and `./data/redis:/data`. The DB is at `./data/app/peh.db`, not `./data/peh.db`.

### D8. Backend package name doesn't match project
- `backend/package.json`: `"name": "videocompress-manager-backend"`.
- `BACKEND_SPECS.md` title: "VideoCompress Manager".
- The project was renamed to "PEH (Pouille Encoder Helper)" but the backend still uses the old name.

### D9. BACKEND_SPECS.md API table is incomplete
- Missing endpoints that exist in the code: `DELETE /api/videos/:id`, `POST /api/videos/:id/retry`, `POST /api/videos/:id/restore`, `POST /api/libraries/:id/match`, `POST /api/videos/override-bulk`, `POST /api/encode/enqueue`, `GET /api/jobs`, `GET /api/fs/list`, `GET /api/health`, `GET /api/libraries/stats`, `GET /api/libraries/:id/stats`.

### D10. context.md API table is complete but misses `DELETE /api/videos/:id`
- context.md §5 lists most endpoints but is missing `DELETE /api/videos/:id`, `POST /api/videos/:id/retry`, and `POST /api/videos/:id/restore` which all exist in the code.

---

## E. Summary Scorecard

| Category | Count |
|----------|-------|
| Critical bugs (features silently broken) | 7 |
| Major functional issues | 7 |
| Minor code/UX issues | 15 |
| Documentation/context inconsistencies | 10 |
| **Total findings** | **39** |

### Top 5 priorities to fix
1. **A4** — Prisma not in prod image (container startup depends on npm registry)
2. **A1+A2+A3** — Three settings are dead code (maxJobsPerHour, scheduleWindow, autoScan)
3. **A6** — Matcher produces false matches on reset videos with cleared metadata
4. **A5** — Scan worker Redis memory leak (no job cleanup)
5. **B2+B3** — Race conditions on active encode jobs (delete/re-enqueue doesn't stop running encodes)

### Context.md vs. project coherence verdict
context.md is **~80% accurate** but contains 10 documented inconsistencies (section D). The most significant are: the `scheduleWindow` type (docs describe a 7×24 boolean matrix; code uses start/end times), missing files (scanner.ts, prober.ts), and wrong field names (sizeBeforeEncode vs originalSizeBytes). The API table in §5 is nearly complete but misses 3 video action endpoints. The overall architecture description is correct; the discrepancies are mostly in the detailed service/data-model specs.