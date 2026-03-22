# Project Context: PEH - VideoCompress Manager (Pouille's Encoder Helper)
    
    ## 1. Project Description
    **PEH (Pouille's Encoder Helper)** is a video library management application designed to automate and supervise the compression of large video files. The application allows defining **compression profiles** (rules based on duration, resolution, or size) and scanning **libraries** (server folders) to identify videos requiring processing.
    
    The interface controls a robust compression engine ("Pouille Encoder") running via Docker with NVIDIA hardware support. The system is designed as a monolith capable of handling massive libraries (> 80,000 videos).
    
    ## 2. Technical Stack
    *   **Architecture**: Monolith (Node.js Backend serving React Frontend in the same container).
    *   **Frontend**: React 19 (TSX), TypeScript, Vite 7.
    *   **UI/UX**: Tailwind CSS + **shadcn/ui** (based on Radix UI).
    *   **Icons**: Lucide-React.
    *   **Backend**: Node.js, Express, TypeScript.
    *   **Database**: SQLite managed by **Prisma ORM** (High-performance indexing).
    *   **Queue Management**: BullMQ + Redis (Instance named `peh-redis`).
    *   **Video Processing**: FFmpeg/ffprobe for technical metadata, **fast-xml-parser** for NFO files.
    *   **Containerization**: Docker (Multi-stage build based on Debian Bookworm-slim), with **docker.io** CLI for container interaction.
    
    ## 3. Project Structure
    
    📁 / (Root)
    ├── 📄 BACKEND_SPECS.md      # Detailed API and matching logic specifications.
    ├── 📄 Dockerfile            # Multi-stage Monolith build. Final stage includes docker.io CLI.
    ├── 📄 docker-compose.yml    # Orchestration. Container namespace is `peh-`.
    ├── 📄 nginx.conf            # (Archive) Web server config for SPA routing.
    ├── 📄 .dockerignore         # Docker context exclusions.
    ├── 📁 data/                 # Persistent volumes (app/ for peh.db, redis/ for Queue data).
    ├── 📁 app/                  # React Frontend Application
    │   ├── 📄 package.json      
    │   ├── 📄 tailwind.config.js
    │   ├── 📄 components.json   
    │   └── 📁 src/
    │       ├── 📄 main.tsx      
    │       ├── 📄 App.tsx       
    │       ├── 📄 index.css     
    │       ├── 📁 components/
    │       │   ├── 📄 Layout.tsx
    │       │   ├── 📄 FileBrowser.tsx   # Container file system explorer.
    │       │   ├── 📁 pages/
    │       │   │   ├── 📄 Dashboard.tsx 
    │       │   │   ├── 📄 Libraries.tsx 
    │       │   │   ├── 📄 LibraryDetail.tsx # Server-side paginated table with sorting/filtering.
    │       │   │   └── 📄 Profiles.tsx  
    │       │   └── 📁 ui/               
    │       ├── 📁 hooks/
    │       │   ├── 📄 useAppState.ts    # Fetches data via API, no global video state to prevent memory leaks.
    │       │   └── 📄 use-mobile.ts     
    │       ├── 📁 types/
    │       │   └── 📄 index.ts          
    │       └── 📁 lib/
    │           └── 📄 utils.ts          
    └── 📁 backend/              # Node.js Backend Application
        ├── 📄 package.json      
        ├── 📄 tsconfig.json     
        ├── 📁 prisma/
        │   └── 📄 schema.prisma # Video model includes BigInt sizes/bitrates and technical metadata.
        └── 📁 src/
            ├── 📄 index.ts      # Server entry point. Includes paginated routes and aggregations.
            ├── 📁 config/       
            ├── 📁 services/
            │   ├── 📄 scanner.ts   
            │   ├── 📄 prober.ts    
            │   ├── 📄 matcher.ts   # (Concept)
            │   └── 📄 docker.ts    # (Concept)
            └── 📁 queue/
                ├── 📄 engine.ts    
                └── 📄 worker.ts    # Implemented multi-stage scanner (NFO, ffprobe, Pouille `stats`).
    
    ## 4. Pouille Encoder Documentation
    
    ··············································································
    :                                                                            :
    :       ___            _ ____   _          ____                 __           :
    :      / _ \___  __ __(_) / /__( )___     / __/__  _______  ___/ /__ ____    :
    :     / ___/ _ \/ // / / / / -_)/(_-<    / _// _ \/ __/ _ \/ _  / -_) __/    :
    :    /_/   \___/\_,_/_/_/_/\__/ /___/   /___/_//_/\__/\___/\_,_/\__/_/       :
    :                                                                            :
    ··············································································
    
    Simplified command to reduce bitrate of video file with ludicrously higher
    bitrate than necessary.
    
    Starting the container
    Container: docker.nexus3.tirlibibi.net/tirlibibi/encoder:latest
    Ex: docker run \
    --rm -it \
    --runtime=nvidia \
    -e 'NVIDIA_VISIBLE_DEVICES'='all' \
    -e 'NVIDIA_DRIVER_CAPABILITIES'='all' \
    -v /path/to/movies:/movies \
    -v /path/to/backups:/mnt/backup \
    -v /path/to/tmp/folder:/tmp/encode \
    docker.nexus3.tirlibibi.net/tirlibibi/encoder:latest
    
    In the container use the encode or the restore command.
    
    ··············································································
    
    Usage:
    restore file
    restore infolder
    
    Only files that were backuped and where the backup still exist will be restored.
    If a backup is not possible for any reason, the file will not be touched.
    
    ··············································································
    
    Usage:
    stats file
    stats infolder
    
    Scan and report information on number of files converted and the gain obtained
    
    ··············································································
    
    Usage:
    remux file
    remux infolder
    
    Remux allows you to:
    - extract a track from a file
    - manually remux a file or a folder
    
    ··············································································
    
    Usage:
    encode [options] infile
    encode [options] infolder
    
    Officially supported file format: mkv mp4 mov avi m2ts
    
    Flags:
    -h | --help          Display this page and exit
    --dryrun             Simulate, do not actually change any file
                        env: ENC_DO_DRYRUN (true/false)
    -f | --force-encode  Force encoding even if it was detected to have been done previously
                        env: ENC_FORCE_ENCODE (true/false)
    --force-remux        Force to reconcider remuxed file
                        env: ENC_FORCE_REMUX (true/false)
    --show-command       Display command lines used by the scripts
                        env: ENC_SHOW_COMMAND (true/false)
    --show-ffmpeg        Allow ffmpeg verbosity on screen
                        env: ENC_SHOW_FFMPEG (true/false)
    --clean-force-flag   Remove all forced flag from streams
                        env: ENC_CLEAN_FORCE_FLAG (true/false)
    --no-streams-rename  Do not change titles of streams
                        env: ENC_NO_RENAME_STREAM (true/false)
    --no-crop            Do not crop automatically black borders around the video
                        env: ENC_NO_CROP (true/false)
    --no-backup          Disable the auto backup of original file
                        env: ENC_NO_BACKUP (true/false)
    --no-probe-result    Do not probe and display information of the resulting file
                        env: ENC_NO_PROBE_RESULT (true/false)
    --do-gop             Detect size of GOPs and display it. It doesn't affect
                        encoding. It's purely for information. It's disable by default
                        as it takes some time detect.
                        env: ENC_DO_GOP (true/false)
    --debug              Enable debugging features. Display extra information,
                        dump step by step bash execution in a temporary folder.
                        env: ENC_DO_DEBUG (true/false)
    -s | --screen        Start the execution in a screen session
                        env: ENC_USE_SCREEN (true/false)
    --                   Stop processing more options
    
    Options:
    --encoder format     Force a specific encoder
                        Possible values: h264 hevc h265(hevc encoded by cpu)
                        Default is identical of the source file
                        env: ENC_FORCED_ENCODER
    --container type     Force container type for new file
                        Possible values: mkv mp4 avi mov
                        Default is identical of the source file
                        env: ENC_FORCED_CONTAINER
    --title str          Force the metadata title of the file
                        env: ENC_NEW_TITLE
    --tmp dir            Specify the temporary dir used for processing streams
                        Default is "/tmp/encode"
                        env: ENC_TMP_ROOT
    -t | --thread int    Define the number of thread ffmpeg can use
                        Must be between 1 and 32, default is 8
                        env: ENC_NB_THREADS
    --cq int             Set the quality factor from 10 (high quality) to 30 (low quality)
                        Must be between 10 and 30, default is 25
                        env: ENC_VIDEO_CQ
    --max-bitrate int    Set the maximum bitrate of the encoding stream. Unit if the bit/s
                        Must be a positive number.
                        Default is 40000000 (40Mbps)
                        env: ENC_VIDEO_MAXRATE
    --sample dir         Process only 1 minute of source video/s in the provided dir
                        env: ENC_SAMPLE_FOLDER
    --backup-dir dir     Set the backup destination. dir can be an absolute
                        or relative path. If a relative path is provided, it will be
                        relative from the path of the file being converted.
                        Default is '/mnt/backup'
                        env: ENC_BACKUP_FOLDER
    
    Language:
    -d | --default-language lng    Define the default language
                        Track matching this language will be set as default regardless of previously defined
                        default tracks.
                        env: ENC_DEFAULT_LANGUAGE
    -u | --unknown-language lng    Define the unknown language
                        This language will be used only on tracks that don't have a language assigned to
                        them even after any other king of language assignment strategy.
                        env: ENC_UNKNOWN_LANGUAGE
    -o | --original-language lng   Define the original language
                        This language will be used only on video track with undefined language and if
                        no track have been flagged with Original.
                        Language of track with original language have precedence over this setting.
                        env: ENC_ORIGINAL_LANGUAGE
    --audio-filter lng   Comma separated list of languages to keep for audio tracks
                        Languages are defined by their 3 letters id
                        ref: https://en.wikipedia.org/wiki/List_of_ISO_639_language_codes "Set 2/B"
                        An empty string "" disables the filtering
                        Default is disabled ""
                        env: ENC_AUDIO_LANGUAGE_FILTER
    --text-filterlng     Comma separated list of languages to keep for text tracks
                        An empty string "" disables the filtering
                        ref: https://en.wikipedia.org/wiki/List_of_ISO_639_language_codes "Set 2/B"
                        Default is "fre,eng,jpn"
                        env: ENC_TEXT_LANGUAGE_FILTER
    
    Order of priority to define original language:
    1. Tracks already containing the original flag
    2. Language of the video track if defined
    3. Parameter of the --original-language
    N.B. on filtering: Despite parameters on audio and text filters, the original language is always
                        preserved
    
    Filtering files:
    --br-bracket min:max  Allows encoding only if the average bitrate of
                        the input file is within the min max values.
                        To be encoded, input video streams must be higher or equal to min Kbps
                        and strickly lower than max Kbps.
                        Unit is Kbps, values must be between 10 Kbps and 100000 Kbps (100 Mbps)
                        In order to not set a min or max value, remove the number
                        Ex:  :16000, allows encoding to all bitrate strickly lower than 16 Mbps
                        Default disabled
                        env: ENC_BITRATE_BRACKET
    --tag-filter tags    Comma separated list of group of tags. Each group of tags
                        can be composed of one or multiple tag. Each tag must be precedeed by a + or -.
                        The + indicate that the tag must be present, as opposed to the - that strickly
                        forbid the presence of this tag.
                        ex: +sdr-10,-hdr+hevc-10+4k,+sdr-4k
                        This will only allow movies that are either "with sdr but not 10bits" or
                        "not hdr with hevc not 10 with 4k" or "with sdr not 4k". Tags can be in any order.
                        list of possible tags:
                        - Codec: hevc h264 ... (read from movie file, so others are possible)
                        - Dynamic resolution: sdr hdr hdr10 hdr10plus hdr10dolby
                        - Screen resolution: 8k 4k 1440p 1080p 720p 576p 480p
                        - Bit depth: 8 10  ... (read from movie file, so others are possible)
                        Default is disable
                        env: ENC_TAG_FILTER
    --force-encode-before date Force encoding if the file was encoded before the 
                        provided date or if not previously encoded otherwise skip the file.
                        date: ENC_FORCE_ENCODE_BEFORE must be in the format "YYYY-MM-DD"
    --max-growth-ratio ratio   Set maximum ratio of the new video stream compared to 
                        the original video stream size. If bigger the new file is discarded,
                        and the original file will only be remapped (when implemented).
                        ratio is a percentage, 100 is 100% from the original size.
                        Must be between 10 (10%) and 1000 (1000%), 0 to disable the test
                        Default disabled
                        env: ENC_MAX_GROWTH_RATIO
    --no-filter-remux    Disable the remuxing of the file when one of the filters fails.
                        These filters are bitrate bracketing and tags.
                        Default disabled, so remux will be performed if tag or bitrate filtering fails
                        env: ENC_NO_FILTER_REMUX
    --no-growth-remux    Disable the remuxing when the growth of video track is over the growth
                        threshold.
                        Default disabled, so remux will be performed if tag or bitrate filtering fails
                        env: ENC_NO_GROWTH_REMUX
    
    
    ··············································································
    
    Available commands:
    encode  [options] infile/infolder
            Encode a file or a folder
    
    restore [options] infile/infolder
            Restore a file or a folder that have been encoded and that the backup file still exist
    
    stats   [options] infile/infolder
            Return stats of a file or a folder that have been encoded or not
    
    remux   [options] infile/infolder
            Manually remux file or folder (encoded or not):
                - extract track(s)
                - add external track(s)
                - remux a file
    
    ## 5. Queue & Management Logic (PEH Specs)
    *   **Scan Process**: 
        - Triggered via API `/api/libraries/:id/scan`.
        - Jobs are processed by `worker.ts` with BullMQ.
        - The worker performs a multi-stage analysis for each new file:
            1.  **NFO Parsing**: Reads adjacent `.nfo` files to extract `seriesTitle`, `season`, `episode`.
            2.  **FFprobe**: Executes `ffprobe` to get technical metadata (`width`, `height`, `codec`, `duration`, `bitrate`).
            3.  **Pouille Stats**: Executes `docker exec[container] stats` to check for prior encoding and populate `compressedSizeBytes`.
    *   **Status Flags (State Machine)**: 
        - `UNTESTED`: File detected, metadata not read. The scan process transitions files out of this state.
        - `SIZE_OK`: Metadata read, matches profile criteria, no action required.
        - `SHOULD_COMPRESS`: Matches a profile, ready for the queue.
        - `COMPRESSING`: Being processed by BullMQ / Docker exec.
        - `BYPASSED`: Manually ignored by user.
        - `FORCE_COMPRESS`: Manually forced by user.
        - `ERROR`: Scan or encoding failure.
    
    ## 6. Current State & Next Steps
    *   **Resolved**: 
        - Project renamed from PEF to PEH (Pouille's Encoder Helper).
        - Fixed `PrismaClientKnownRequestError` (P2023) by migrating `bitrate` and `originalSizeBytes` to `BigInt` to handle abnormally large outputs from `ffprobe`.
        - Fixed client-side memory crash by removing the global fetch of all videos. Frontend now relies on DB aggregation.
    *   **Completed Features**:
        *   **Library CRUD**: Frontend is fully connected to the database for creating, updating, and deleting libraries.
        *   **Container File Explorer**: A file browser is available in the UI for path selection.
        *   **Multi-Stage Scanner**: The BullMQ worker is implemented to perform NFO parsing, ffprobe analysis, and Pouille Encoder `stats` checks.
        *   **LibraryDetail View**: Server-side paginated table implemented with dynamic sorting, search, and status filtering.
        *   **Dashboard & Libraries Overviews**: Connected to the backend to calculate `videoCount` and `totalSize` dynamically without loading full data sets into RAM.
    *   **Next Steps for Next Session**:
        1.  **Implement Global Stats API**: Create a `/api/stats` endpoint to supply real aggregate numbers (pending, compressed, bypassed) to `Dashboard.tsx` and `Libraries.tsx` (which are currently mocked to 0).
        2.  **Connect `Profiles.tsx` to the Database**: Replace mock data with real API calls for profile management.
        3.  **Implement `matcher.ts` Logic**: Begin development on the service that compares video metadata against compression profiles to transition videos from `UNTESTED` to `SHOULD_COMPRESS` or `SIZE_OK`.
    
    ## 7. Operational Notes
    *   To completely reset the database, run `docker compose down -v`.
    *   After changing backend dependencies in `package.json`, a full rebuild is necessary: `docker compose build --no-cache`.
    *   The `docker-compose.yml` file now automatically applies database schema changes on startup using `npx prisma db push --accept-data-loss`.
    *   Container naming convention has been updated to use `peh-` prefixes.