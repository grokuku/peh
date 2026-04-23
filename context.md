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