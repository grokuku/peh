```markdown
# Backend Specifications - VideoCompress Manager

## 1. System Overview & Architecture

VideoCompress Manager is a background service designed to scan directories, extract metadata, evaluate video files against customizable compression profiles, and dispatch encoding jobs to an isolated Docker container running **Pouille Encoder**.

### Tech Stack
*   **Core**: Node.js + Express + TypeScript
*   **Database**: SQLite (local, single-file, highly portable)
*   **Queue Engine**: BullMQ + Redis (for concurrency, rate limiting, and scheduling)
*   **Execution**: Docker Socket (`/var/run/docker.sock`) to spawn `docker exec` commands.
*   **Metadata Parser**: `fluent-ffmpeg` (ffprobe wrapper)

---

## 2. Data Models (SQLite Schema)

### 2.1 Global Settings
Controls the BullMQ queue behavior and system-wide constraints.
```typescript
interface GlobalSettings {
  id: string;
  maxConcurrentJobs: number;     // e.g., 1 or 2
  maxJobsPerHour?: number;       // Optional rate limiting
  
  // Scheduling Window (When is the queue allowed to process jobs?)
  // Array of 7 days, each containing an array of 24 booleans (hours)
  scheduleWindow: boolean[][];   
}
```

### 2.2 Library
Represents a physical folder on the server.
```typescript
interface Library {
  id: string;
  name: string;
  path: string;                  // Absolute path (e.g., /video/cinema/)
  
  // OPTION B: Waterfall profile mapping
  // Ordered array of Profile IDs. System tests profiles[0], then profiles[1], etc.
  profileIds: string[];          
  
  autoScan: boolean;
  createdAt: Date;
}
```

### 2.3 Compression Profile (Pouille Encoder Mapping)
Exhaustive configuration mapping directly to Pouille Encoder CLI flags.
```typescript
interface CompressionProfile {
  id: string;
  name: string;
  
  // --- 0. Execution Mode ---
  type: 'ENCODE' | 'REMUX';           // Defines the base CLI command to run
  
  // --- 1. Video Settings (Ignored if type === 'REMUX') ---
  encoder?: 'h264' | 'hevc' | 'h265'; // --encoder
  container?: 'mkv' | 'mp4' | 'avi' | 'mov'; // --container
  videoCQ?: number;                   // --cq (10-30, default 25)
  videoMaxRate?: number;              // --max-bitrate (in bps)
  noCrop: boolean;                    // --no-crop
  
  // --- 2. Audio & Text Settings ---
  defaultLanguage?: string;           // -d
  unknownLanguage?: string;           // -u
  originalLanguage?: string;          // -o
  audioFilter?: string;               // --audio-filter (e.g. "eng,fre")
  textFilter?: string;                // --text-filter
  cleanForceFlag: boolean;            // --clean-force-flag
  noStreamsRename: boolean;           // --no-streams-rename
  
  // --- 3. Filtering & Triggers (The Matchers) ---
  brBracket?: string;                 // --br-bracket (e.g. "10000:")
  tagFilter?: string;                 // --tag-filter (e.g. "+hevc+4k")
  maxGrowthRatio?: number;            // --max-growth-ratio
  noFilterRemux: boolean;             // --no-filter-remux
  noGrowthRemux: boolean;             // --no-growth-remux
  
  // --- 4. System & Advanced ---
  threads?: number;                   // -t
  noBackup: boolean;                  // --no-backup
  backupDir?: string;                 // --backup-dir
  tmpDir?: string;                    // --tmp
  forceEncode: boolean;               // -f
}
```

### 2.4 Video
Tracks the lifecycle and metadata of a specific file.
```typescript
type VideoStatus = 
  | 'UNTESTED'        // Newly discovered, needs ffprobe
  | 'SIZE_OK'         // Scanned, matches criteria, no action needed
  | 'SHOULD_COMPRESS' // Scanned, needs compression
  | 'COMPRESSING'     // Currently running in BullMQ/Docker
  | 'BYPASSED'        // User manually disabled encoding (Don't encode)
  | 'FORCE_COMPRESS'  // User manually forced encoding
  | 'ERROR';

interface Video {
  id: string;
  libraryId: string;
  filename: string;
  absolutePath: string;
  
  // Metadata Cache (Fast Scan)
  sizeBytes: number;             // Used for Pre-flight checks
  lastModified: Date;
  
  // Metadata Cache (Deep Scan via ffprobe)
  duration?: number;             // seconds
  width?: number;                // px
  height?: number;               // px
  bitrate?: number;              // bps
  videoCodec?: string;
  audioCodecs?: string;          // comma separated list
  
  // State Machine
  status: VideoStatus;
  matchedProfileId?: string;     // The profile selected during the Waterfall check
  
  createdAt: Date;
  updatedAt: Date;
}
```

---

## 3. The Smart Pipeline (Business Logic)

### Phase 1: Discovery (Fast Scan)
*   Triggered by CRON or manual request.
*   Reads directory contents.
*   If file doesn't exist in DB: Insert as `UNTESTED`, save `sizeBytes` (via `fs.stat`).
*   If file exists but `fs.stat.size` differs from DB `sizeBytes`: Reset to `UNTESTED`, clear deep metadata.

### Phase 2: Probing (Deep Scan)
*   Background worker picks `UNTESTED` videos.
*   Runs `ffprobe` to extract resolution, codecs, bitrate.
*   Updates DB cache. Moves to **Phase 3**.

### Phase 3: Waterfall Matching (Option B)
*   Fetches the Library's `profileIds` (ordered array).
*   For each profile, checks if the video triggers the rules (e.g., Tag Filters like `+hevc+4k`, or Bitrate Brackets).
*   **Match Found**: Video status becomes `SHOULD_COMPRESS`, assigns `matchedProfileId`.
*   **No Match**: Video status becomes `SIZE_OK`.

### Phase 4: Queue Orchestration (BullMQ)
*   BullMQ is configured with `concurrency: GlobalSettings.maxConcurrentJobs`.
*   A Cron job runs every minute to check `GlobalSettings.scheduleWindow`.
    *   If current hour is authorized: `queue.resume()`.
    *   If current hour is forbidden: `queue.pause()` (Running jobs finish, new ones wait).
*   Rate limiting is applied natively via BullMQ's `limiter` option.

### Phase 5: Pre-Flight Check & Execution
When BullMQ picks a job:
1.  **Safety Check**: Run `fs.stat(absolutePath)`.
2.  If current size !== `Video.sizeBytes` -> File modified! Abort job, reset status to `UNTESTED`.
3.  If safe: Generate Pouille Encoder command (`encode` or `remux`) based on `matchedProfileId`.
4.  Update status to `COMPRESSING`.
5.  **Execute**:
    ```bash
    docker exec -u 99:100 -t Pouille-encoder /bin/bash -c "[MODE] [GENERATED_FLAGS] '/path/to/movie.mkv'"
    ```
6.  On success: Update `sizeBytes` to new file size, set status to `SIZE_OK`.

---

## 4. API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET/PUT | `/api/settings` | Manage Global Settings (Concurrency, Schedule) |
| GET/POST/PUT/DEL | `/api/profiles` | CRUD for Compression Profiles |
| GET/POST/PUT/DEL | `/api/libraries` | CRUD for Libraries |
| POST | `/api/libraries/:id/scan` | Trigger Fast Scan |
| GET | `/api/libraries/:id/videos` | List videos with filters/pagination |
| POST | `/api/videos/:id/override` | Set status to `BYPASSED` or `FORCE_COMPRESS` |
| GET | `/api/jobs/status` | Real-time queue metrics (Pending, Active) |

---

## 5. Directory Structure Overview

```text
/backend/
├── src/
│   ├── config/          # DB init (SQLite), Redis connection
│   ├── models/          # TypeORM or simple SQLite schemas
│   ├── routes/          # Express API definitions
│   ├── services/
│   │   ├── scanner.ts   # Phase 1: Fast Scan (fs.stat)
│   │   ├── prober.ts    # Phase 2: Deep Scan (ffprobe)
│   │   ├── matcher.ts   # Phase 3: Waterfall logic
│   │   └── docker.ts    # Phase 5: Command generator & docker exec runner
│   └── queue/
│       ├── engine.ts    # BullMQ initialization & Schedule check
│       └── worker.ts    # Job processor
```
```