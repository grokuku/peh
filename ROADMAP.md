# 🗺️ ROADMAP — PEH (Pouille Encoder Helper)

> **Document de référence et de planification pour le projet PEH.**
> Dernière mise à jour : audit complet du codebase + intégration des correctifs multi-sessions.

---

## 📋 Table des matières

1. [Vue d'ensemble du projet](#1-vue-densemble-du-projet)
2. [Architecture technique](#2-architecture-technique)
3. [Décisions de conception clés](#3-décisions-de-conception-clés)
4. [Machine d'états des vidéos](#4-machine-détats-des-vidéos)
5. [Référence CLI Pouille Encoder](#5-référence-cli-pouille-encoder)
6. [Modèles de données détaillés](#6-modèles-de-données-détaillés)
7. [Phases du pipeline](#7-phases-du-pipeline)
8. [Navigation frontend](#8-navigation-frontend)
9. [Notes opérationnelles](#9-notes-opérationnelles)
10. [Journal des changements récents](#10-journal-des-changements-récents)
11. [Problèmes connus restants](#11-problèmes-connus-restants)
12. [Feuille de route future](#12-feuille-de-route-future)

---

## 1. Vue d'ensemble du projet

### 🎯 Qu'est-ce que PEH ?

**PEH (Pouille Encoder Helper)** est une application web de gestion de bibliothèques vidéo qui automatise et supervise la compression vidéo via **Pouille Encoder** (exécuté dans un conteneur Docker). L'application permet de :

- Définir des **profils de compression** (règles basées sur durée, résolution, taille, bitrate, tags)
- Scanner des **bibliothèques** (dossiers serveur) pour identifier et catégoriser les vidéos
- **Enfiler et monitorer** les jobs d'encodage en temps réel
- Visualiser des **statistiques globales** (espace économisé, ratio de compression)
- Configurer des **fenêtres de planification** et des limites de débit

Conçu comme un monolithe capable de gérer des bibliothèques massives (> 80 000 vidéos).

### 🛠️ Stack technique

| Couche | Technologies |
|--------|-------------|
| **Frontend** | React 19 (TSX), TypeScript, Vite 7, Tailwind CSS, shadcn/ui (Radix), Lucide-React |
| **Backend** | Node.js, Express, TypeScript |
| **Base de données** | SQLite via Prisma ORM (champs BigInt pour tailles/bitrates) |
| **File de jobs** | BullMQ + Redis (`peh-redis`) pour scan et encodage |
| **Métadonnées** | FFmpeg/ffprobe (via `execFile`), `fast-xml-parser` pour NFO |
| **Conteneurisation** | Docker multi-stage (Debian Bookworm-slim), `docker.io` CLI pour `docker exec` |

---

## 2. Architecture technique

### 🏗️ Structure monolithique

```
peh-app (conteneur unique)
├── Node.js / Express
│   ├── API REST (/api/*)
│   ├── Sert le frontend statique (React build)
│   ├── Queue BullMQ (encode + scan workers)
│   └── Prisma → SQLite (/app/data/peh.db)
└── peh-redis (conteneur dédié)
    └── Données de file BullMQ
```

### 📁 Structure des répertoires

```
/workspace/
├── docker-compose.yml          # peh-app + peh-redis
├── Dockerfile                  # Build multi-stage (frontend → backend → prod)
├── app/                        # Frontend React
│   └── src/
│       ├── App.tsx             # Router React (deep linking)
│       ├── components/
│       │   ├── Layout.tsx      # Sidebar + navigation + health check
│       │   ├── FileBrowser.tsx # Navigateur de fichiers (restrict FS_ROOT)
│       │   ├── ThemeSwitcher.tsx
│       │   └── pages/
│       │       ├── Dashboard.tsx
│       │       ├── Libraries.tsx
│       │       ├── LibraryDetail.tsx
│       │       ├── Profiles.tsx
│       │       ├── Settings.tsx
│       │       └── EncodingMonitor.tsx
│       ├── hooks/
│       │   ├── useAppState.ts
│       │   ├── useTheme.ts
│       │   └── useHealthCheck.ts
│       ├── themes/
│       │   └── index.ts        # 5 thèmes (Nord, Gruvbox, Dracula, Catppuccin, Solarized)
│       └── lib/
│           └── utils.ts        # formatSize (gère BigInt), cn()
├── backend/
│   ├── prisma/
│   │   └── schema.prisma       # Video, Library, CompressionProfile, GlobalSettings
│   └── src/
│       ├── index.ts            # API Express (toutes les routes)
│       ├── config/prisma.ts    # Singleton PrismaClient
│       ├── services/
│       │   ├── matcher.ts      # Moteur de correspondance de profils (waterfall)
│       │   └── docker.ts       # Générateur de commande Pouille + exécuteur
│       └── queue/
│           ├── engine.ts       # File BullMQ, worker, contrôle concurrence/limite/planning
│           └── worker.ts       # Worker de scan (NFO → ffprobe → stats Pouille)
└── data/                       # Volumes persistants (peh.db, redis)
```

### 🔄 Flux de données

```
[Scan déclenché]
    │
    ▼
walkDir() → fs.stat() → nouvelle vidéo UNTESTED
    │
    ▼
probeFile() (ffprobe) → métadonnées techniques
    │
    ▼
Détection bande-annonce (durée < 8 min) → BYPASSED
    │ (si pas une bande-annonce)
    ▼
docker exec Pouille-encoder stats → taille originale/encodée
    │
    ▼
matchLibraryVideos() → waterfall de profils
    │
    ├── Match trouvé → SHOULD_COMPRESS + matchedProfileId
    │       │
    │       ▼
    │   enqueueVideosForEncoding() → BullMQ encode queue
    │       │
    │       ▼
    │   executeEncodeJob() → docker exec Pouille-encoder encode
    │       │
    │       ▼
    │   SIZE_OK + compressedSizeBytes mis à jour
    │
    └── Pas de match → SIZE_OK
```

### 🌐 API Endpoints

| Méthode | Chemin | Description |
|---------|--------|-------------|
| GET | `/api/health` | Vérification de l'état du serveur |
| GET/PUT | `/api/settings` | Paramètres globaux (singleton) |
| GET/POST | `/api/profiles` | Liste/création de profils |
| PUT/DELETE | `/api/profiles/:id` | Modification/suppression de profil |
| GET/POST/PUT/DELETE | `/api/libraries` | CRUD des bibliothèques |
| GET | `/api/libraries/:id/videos` | Vidéos paginées (tri/filtre côté serveur) |
| GET | `/api/libraries/:id/stats` | Comptes de statut par bibliothèque |
| GET | `/api/libraries/stats` | Agrégation des statuts toutes bibliothèques |
| POST | `/api/libraries/:id/scan` | Enfiler un job de scan |
| POST | `/api/libraries/:id/match` | Re-exécuter le matcher |
| GET | `/api/stats` | Statistiques globales |
| GET | `/api/videos` | Liste héritée (max 100) |
| POST | `/api/videos/override-bulk` | Override en masse (BYPASSED/FORCE_COMPRESS) |
| POST | `/api/videos/:id/override` | Override d'une vidéo |
| DELETE | `/api/videos/:id` | Supprimer une vidéo |
| POST | `/api/videos/:id/retry` | Réessayer une vidéo en erreur |
| POST | `/api/videos/:id/restore` | Restaurer depuis backup Pouille |
| POST | `/api/encode/enqueue` | Enfiler toutes les vidéos en attente |
| GET | `/api/jobs/status` | Comptes de jobs (active/failed/completed) |
| GET | `/api/jobs` | Liste détaillée des jobs avec métadonnées vidéo |
| DELETE | `/api/jobs/:jobId` | Supprimer un job |
| DELETE | `/api/jobs` | Nettoyer les jobs par état |
| GET | `/api/scans/active` | Scans actifs avec progression |
| GET | `/api/fs/list` | Navigateur de fichiers (restreint à FS_ROOT) |

---

## 3. Décisions de conception clés

### 🔐 Sécurité et robustesse

| Décision | Rationale | Implémentation |
|----------|-----------|----------------|
| **PrismaClient singleton** | Évite l'épuisement du pool de connexions | `config/prisma.ts` — une seule instance globale |
| **Sérialisation BigInt** | Prévient la perte de précision JSON (> 2^53) | `serializeBigInt()` convertit en string dans toutes les réponses API |
| **Prévention injection shell** | Aucune interpolation de chaîne dans les commandes | `execFile` avec tableaux d'arguments partout (jamais `exec`) |
| **`docker exec -t -e TERM=xterm`** | Pouille Encoder nécessite TTY pour `tput`/`stty` | Codes ANSI retirés après capture |
| **Protection travers de chemin** | Empêche la navigation hors du répertoire racine | `resolved.startsWith(root + path.sep)` dans le navigateur de fichiers et la création de bibliothèques |
| **Filesystem root (FS_ROOT)** | Isole l'accès au système de fichiers | Variable d'environnement `FS_ROOT` (défaut: `/video`) |

### ⚙️ Queue et orchestration

| Décision | Rationale | Implémentation |
|----------|-----------|----------------|
| **Déduplication BullMQ par jobId** | Recherche O(1), évite les jobs dupliqués | `encode-${videoId}` comme jobId |
| **Échec avant re-enqueue** | Les jobs échoués sont supprimés avant ré-enrôlement | `encodeQueue.remove(jobId)` puis `.add()` |
| **Singleton scanQueue** | Évite les connexions Redis éphémères | Queue partagée exportée depuis `engine.ts` |
| **Nettoyage automatique des jobs** | Évite la fuite mémoire Redis | `removeOnComplete: { count: 1000 }`, `removeOnFail: { age: 86400 }` |
| **Worker recréé pour changement de limite** | BullMQ limiter est défini à la construction | `recreateEncodeWorker()` immédiat ou différé |
| **Vérification de job actif** | Évite les encodages dupliqués | `isEncodeJobActive()` vérifie l'état BullMQ avant re-enqueue/suppression |

### 🎨 Frontend

| Décision | Rationale | Implémentation |
|----------|-----------|----------------|
| **React Router pour deep linking** | URLs partageables, navigation navigateur | `BrowserRouter` avec routes `/libraries/:id` etc. |
| **Système de thèmes CSS variables** | 5 thèmes sans recompilation | Variables HSL injectées via `useTheme()`, `localStorage` |
| **Focus rings adaptés au thème** | Accessibilité visuelle cohérente | `--ring` défini par thème, appliqué sur tous les éléments interactifs |
| **Health check temps réel** | Feedback immédiat sur l'état du serveur | `useHealthCheck()` — polling `/api/health` toutes les 30s |
| **Polling des scans** | Feedback de progression pendant le scan | `GET /api/scans/active` avec `job.progress()` |

### 🗄️ Base de données

| Décision | Rationale | Implémentation |
|----------|-----------|----------------|
| **GlobalSettings singleton** | Une seule ligne de configuration | `upsert` avec `id: '__singleton__'` |
| **Champs BigInt pour tailles** | Précision pour bibliothèques massives | `originalSizeBytes`, `compressedSizeBytes`, `bitrate` en BigInt |
| **Batch queries pour /api/jobs** | Évite N+1 requêtes par job | `findMany` + `Map` au lieu de requêtes individuelles |
| **`lastScan` pour autoScan** | Suivi du dernier scan pour la planification | Champ `DateTime?` sur `Library` |

---

## 4. Machine d'états des vidéos

```
                    ┌──────────────┐
          Nouvelle  │   UNTESTED   │  Métadonnées non lues
         vidéo ───► │              │
                    └──────┬───────┘
                           │ ffprobe + matcher
              ┌────────────┼────────────┐
              │                         │
              ▼                         ▼
    ┌──────────────────┐    ┌──────────────────┐
    │ SHOULD_COMPRESS  │    │     SIZE_OK       │  Métadonnées lues,
    │ Profil matché,   │    │  Aucun profil ne  │  aucune action requise
    │ prêt à encoder   │    │  correspond       │
    └────────┬─────────┘    └──────────────────┘
             │ enqueue
             ▼
    ┌──────────────────┐
    │   COMPRESSING    │  Encodage en cours (Docker exec)
    └────────┬─────────┘
             │
      ┌──────┴──────┐
      │             │
      ▼             ▼
┌──────────┐  ┌──────────┐
│ SIZE_OK  │  │  ERROR   │  Échec d'encodage ou de scan
│ Succès   │  │          │
└──────────┘  └────┬─────┘
                   │ retry → UNTESTED
                   ▼
              ┌──────────┐
              │  UNTESTED │
              └──────────┘

États manuels (intervention utilisateur) :
┌──────────────────┐    ┌──────────────────┐
│    BYPASSED      │    │  FORCE_COMPRESS  │
│ Exclu manuellement│   │ Forcé par user   │
│ (avec raison)    │    │ → enqueue direct │
└──────────────────┘    └──────────────────┘
```

### 📊 Description des statuts

| Statut | Signification | Transitions possibles |
|--------|---------------|----------------------|
| `UNTESTED` | Fichier détecté, métadonnées non lues | → `SIZE_OK`, `SHOULD_COMPRESS`, `BYPASSED` (trailer) |
| `SIZE_OK` | Métadonnées lues, aucun profil ne correspond | → `SHOULD_COMPRESS` (re-match), `BYPASSED`, `FORCE_COMPRESS` |
| `SHOULD_COMPRESS` | Profil matché, prêt à encoder | → `COMPRESSING`, `BYPASSED`, `SIZE_OK` (re-match) |
| `COMPRESSING` | Encodage en cours dans Docker | → `SIZE_OK` (succès), `ERROR` (échec) |
| `BYPASSED` | Exclu manuellement par l'utilisateur (avec raison stockée) | → `FORCE_COMPRESS`, `UNTESTED` (retry) |
| `FORCE_COMPRESS` | Forcé manuellement par l'utilisateur | → `COMPRESSING` (enqueue immédiat) |
| `ERROR` | Échec de scan ou d'encodage | → `UNTESTED` (retry) |

### 🎬 Détection des bandes-annonces

Les vidéos avec une durée < 8 minutes (480 secondes) sont automatiquement marquées `BYPASSED` avec la raison `"Bande-annonce (durée < 8 min)"` pendant le scan. Cette détection s'applique :

- Aux nouveaux fichiers découverts pendant le scan
- Aux fichiers existants dont la taille a changé (re-probe)
- Aux vidéos existantes avec une durée connue courte (mise à jour en masse en fin de scan)

---

## 5. Référence CLI Pouille Encoder

### 🐳 Invocation du conteneur

- **Conteneur** : `Pouille-encoder`
- **Commande d'invocation** : `docker exec -t -e TERM=xterm Pouille-encoder <command> [args]`
- **TTY requis** : L'option `-t` alloue un pseudo-TTY nécessaire pour les appels `tput`/`stty` de Pouille Encoder.
- **TERM=xterm** : Définit le type de terminal pour les appels `tput`.
- **Codes ANSI** : La sortie capturée contient des codes ANSI qui sont retirés après capture.
- **Exécution sécurisée** : `execFile` avec tableaux d'arguments (jamais `exec` avec interpolation de chaîne).

### 📋 Commandes principales

| Commande | Description |
|----------|-------------|
| `encode [options] infile` | Encoder un fichier vidéo |
| `stats file|infolder` | Rapporter les statistiques d'encodage (nb encodages, taille originale/encodée, espace économisé) |
| `restore file|infolder` | Restaurer depuis le backup |
| `remux file|infolder` | Remuxer / extraire les pistes |

### 🚩 Options d'encodage (flags)

| Flag | Description | Champ du profil |
|------|-------------|----------------|
| `--dryrun` | Simulation sans encodage réel | — |
| `-f` / `--force-encode` | Forcer l'encodage même si déjà encodé | `forceEncode` |
| `--encoder` | Codec vidéo (`h264`, `hevc`, `h265`) | `encoder` |
| `--container` | Conteneur de sortie (`mkv`, `mp4`, `avi`, `mov`) | `container` |
| `--cq` | Facteur de qualité (10-30, défaut 25) | `videoCQ` |
| `--max-bitrate` | Bitrate maximum (en bps) | `videoMaxRate` |
| `--br-bracket` | Plage de bitrate (ex. `10000:`) | `brBracket` |
| `--tag-filter` | Filtre par tags (ex. `+hevc+4k`) | `tagFilter` |
| `--default-language` | Langue par défaut | `defaultLanguage` |
| `--unknown-language` | Langue pour pistes inconnues | `unknownLanguage` |
| `--original-language` | Langue originale | `originalLanguage` |
| `--audio-filter` | Filtre audio (ex. `eng,fre`) | `audioFilter` |
| `--text-filter` | Filtre des pistes texte | `textFilter` |
| `--no-crop` | Désactiver le recadrage | `noCrop` |
| `--clean-force-flag` | Nettoyer le flag de force | `cleanForceFlag` |
| `--no-streams-rename` | Ne pas renommer les pistes | `noStreamsRename` |
| `--no-backup` | Pas de backup | `noBackup` |
| `--max-growth-ratio` | Ratio de croissance maximum | `maxGrowthRatio` |
| `-t` | Nombre de threads | `threads` |
| `--backup-dir` | Répertoire de backup | `backupDir` |
| `--tmp` | Répertoire temporaire | `tmpDir` |
| `--no-filter-remux` | Désactiver le filtrage au remux | `noFilterRemux` |
| `--no-growth-remux` | Désactiver la croissance au remux | `noGrowthRemux` |
| `--force-encode-before` | Forcer l'encodage des fichiers modifiés avant une date | `forceEncodeBefore` |

### 🏷️ `--tag-filter` — Filtre par tags

Le filtre par tags permet de cibler (ou exclure) des vidéos selon leurs propriétés techniques. Le matcher PEH utilise `deriveVideoTags()` pour générer les tags d'une vidéo et les comparer au `tagFilter` du profil.

#### Grammaire

- Les groupes de tags sont séparés par des **virgules** (`,`) : c'est un **OU logique** entre groupes — la vidéo matche si **au moins un** groupe est satisfait.
- Au sein d'un groupe, les tags sont concaténés sans séparateur : c'est un **ET logique** — tous les tags du groupe doivent être satisfaits.
- Chaque tag est préfixé par :
  - `+` (plus) : la vidéo **doit posséder** ce tag.
  - `-` (moins) : la vidéo **ne doit pas posséder** ce tag.

**Exemple** : `+sdr-10,-hdr+hevc-10+4k,+sdr-4k`

| Groupe | Lecture | Condition |
|-------|---------|----------|
| `+sdr-10` | SDR **et** pas 10-bit | dynamic range = SDR ∧ bit depth ≠ 10 |
| `-hdr+hevc-10+4k` | pas HDR **et** HEVC **et** 10-bit **et** 4K | dynamic range ≠ HDR ∧ codec = HEVC ∧ bit depth = 10 ∧ resolution = 4K |
| `+sdr-4k` | SDR **et** pas 4K | dynamic range = SDR ∧ resolution ≠ 4K |

La vidéo matche si l'un de ces trois groupes est entièrement satisfait (OU entre groupes, ET au sein d'un groupe).

#### Tags disponibles

| Catégorie | Tags | Description |
|-----------|------|-------------|
| **Codec** | `hevc`, `h264`, `h265`, `mpeg4`, `vp9`, `vp8`, `av1`, `mpeg2`, `mpeg1`, `theora`, `wmv3`, `wmv2`, `wmv1` | Codec vidéo détecté par ffprobe |
| **Dynamic range** | `sdr`, `hdr`, `hdr10`, `hdr10plus`, `hdr10dolby` | Plage dynamique (SDR vs HDR et variantes) |
| **Screen resolution** | `8k`, `4k`, `1440p`, `1080p`, `720p`, `576p`, `480p` | Résolution écran (basée sur la hauteur) |
| **Bit depth** | `8`, `10`, `12`, `14`, `16` | Profondeur de bits (bits par composante couleur) |

#### Comportement de matching PEH

- `deriveVideoTags()` (dans `matcher.ts`) génère les tags de la vidéo à partir des métadonnées ffprobe.
- Si `tagFilter` est vide ou absent → tous les fichiers matchent (pas de filtrage par tags).
- Si `tagFilter` est non vide et `deriveVideoTags()` retourne `[]` (métadonnées manquantes) → la vidéo ne matche **pas** (fail-closed).

### 📐 `--br-bracket` — Plage de bitrate

Filtre les vidéos dont le bitrate tombe dans une plage spécifiée.

- **Unité** : Kbps (kilobits par seconde).
- **Valeurs valides** : entre **10 Kbps** et **100 000 Kbps** (100 Mbps).
- **Inclusivité** : `min` est **inclusif** (`>=`), `max` est **strictement inférieur** (`<`).
  - Exemple : `10000:20000` matche les vidéos avec `10000 <= bitrate < 20000` Kbps.
- **Format** : `min:max` — l'un ou l'autre côté peut être omis :
  - `10000:` → `bitrate >= 10000` Kbps (pas de maximum).
  - `:16000` → `bitrate < 16000` Kbps (pas de minimum).
  - `10000:20000` → `10000 <= bitrate < 20000` Kbps.
- **Validation** : `validateBrBracket()` dans `index.ts` rejette les formats invalides (min ≥ max, valeurs hors plage).

### 📈 `--max-growth-ratio` — Ratio de croissance maximum

Limite la croissance de la taille du fichier après encodage.

- **Unité** : pourcentage. `100` = 100% de la taille originale.
- **Plage valide** : entre **10** (10%) et **1000** (1000%).
- **Désactivation** : `0` désactive la limite (pas de plafond de croissance).
- Si l'encodage produit un fichier plus grand que `originalSize × (maxGrowthRatio / 100)`, le fichier encodé est rejeté et l'original est conservé.

### 📅 `--force-encode-before` — Forçage par date

Force l'encodage des fichiers dont la date de dernière modification est antérieure à la date spécifiée.

- **Format** : `YYYY-MM-DD` (ex. `2024-01-15`).
- **Champ du profil** : `forceEncodeBefore`.
- Combiné avec `--force-encode`, permet de re-encoder les anciens fichiers qui n'ont pas été ré-encodés depuis une certaine date.

---

## 6. Modèles de données détaillés

> Schéma Prisma complet avec description des champs. Voir `backend/prisma/schema.prisma` pour la définition source.

### 6.1 GlobalSettings

Configuration singleton contrôlant le comportement de la file BullMQ et les contraintes système.

| Champ | Type | Description |
|------|------|-------------|
| `id` | `String` | Toujours `'__singleton__'` (une seule ligne) |
| `maxConcurrentJobs` | `Int` | Nombre maximum de jobs d'encodage simultanés (ex. 1 ou 2) |
| `maxJobsPerHour` | `Int?` | Limite de débit optionnelle — recrée le worker avec un `limiter` BullMQ |
| `scheduleWindow` | `String` (JSON) | `{ enabled: boolean, startTime: string, endTime: string }` — fenêtre de planification. Le format historique `boolean[][]` (matrice 7×24) décrit dans les anciennes specs n'a jamais été implémenté. |

### 6.2 Library

Représente un dossier physique sur le serveur.

| Champ | Type | Description |
|------|------|-------------|
| `id` | `String` | Identifiant UUID |
| `name` | `String` | Nom d'affichage |
| `path` | `String` | Chemin absolu (ex. `/video/cinema/`) |
| `profileIds` | `String` (JSON) | Tableau ordonné d'IDs de profils (mapping waterfall) |
| `autoScan` | `Boolean` | Activer le scan automatique |
| `scanInterval` | `Int?` | Intervalle de scan en minutes (pour autoScan) |
| `lastScan` | `DateTime?` | Date du dernier scan (pour la planification autoScan) |
| `createdAt` | `DateTime` | Date de création |

### 6.3 CompressionProfile

Configuration exhaustive mappant directement les flags CLI de Pouille Encoder.

| Champ | Type | Description |
|------|------|-------------|
| `id` | `String` | Identifiant UUID |
| `name` | `String` | Nom du profil |
| `type` | `String` | `'ENCODE'` ou `'REMUX'` — définit la commande CLI de base |
| `encoder` | `String?` | `--encoder` — codec vidéo (`h264`, `hevc`, `h265`). Ignoré si `type=REMUX` |
| `container` | `String?` | `--container` — conteneur de sortie (`mkv`, `mp4`, `avi`, `mov`) |
| `videoCQ` | `Int?` | `--cq` — facteur de qualité (10-30, défaut 25) |
| `videoMaxRate` | `Int?` | `--max-bitrate` — bitrate maximum en bps |
| `noCrop` | `Boolean` | `--no-crop` — désactiver le recadrage |
| `defaultLanguage` | `String?` | `--default-language` |
| `unknownLanguage` | `String?` | `--unknown-language` |
| `originalLanguage` | `String?` | `--original-language` |
| `audioFilter` | `String?` | `--audio-filter` (ex. `eng,fre`) |
| `textFilter` | `String?` | `--text-filter` |
| `cleanForceFlag` | `Boolean` | `--clean-force-flag` |
| `noStreamsRename` | `Boolean` | `--no-streams-rename` |
| `brBracket` | `String?` | `--br-bracket` — plage de bitrate (ex. `10000:`). Validé au format `min:max` |
| `tagFilter` | `String?` | `--tag-filter` (ex. `+hevc+4k`) |
| `maxGrowthRatio` | `Float?` | `--max-growth-ratio` |
| `noFilterRemux` | `Boolean` | `--no-filter-remux` |
| `noGrowthRemux` | `Boolean` | `--no-growth-remux` |
| `threads` | `Int?` | `-t` — nombre de threads |
| `noBackup` | `Boolean` | `--no-backup` |
| `backupDir` | `String?` | `--backup-dir` |
| `tmpDir` | `String?` | `--tmp` |
| `forceEncode` | `Boolean` | `-f` — force l'encodage. ⚠️ Quand activé, **outrepasse tous les critères de correspondance** (le profil matche toutes les vidéos) |

### 6.4 Video

Suit le cycle de vie et les métadonnées d'un fichier spécifique.

| Champ | Type | Description |
|------|------|-------------|
| `id` | `String` | Identifiant UUID |
| `libraryId` | `String` | Référence vers la bibliothèque |
| `filename` | `String` | Nom du fichier |
| `absolutePath` | `String` | Chemin absolu |
| `originalSizeBytes` | `BigInt` | Taille originale du fichier (sérialisé en string) |
| `compressedSizeBytes` | `BigInt?` | Taille après encodage (nullable, sérialisé en string) |
| `bitrate` | `BigInt?` | Bitrate en bps (sérialisé en string) |
| `lastModified` | `DateTime` | Dernière modification du fichier |
| `duration` | `Float?` | Durée en secondes |
| `width` | `Int?` | Largeur en pixels |
| `height` | `Int?` | Hauteur en pixels |
| `videoCodec` | `String?` | Codec vidéo |
| `audioCodecs` | `String?` | Codecs audio (séparés par virgule) |
| `status` | `String` | Voir [§4 Machine d'états](#4-machine-détats-des-vidéos) |
| `matchedProfileId` | `String?` | Profil sélectionné lors du matching waterfall |
| `bypassReason` | `String?` | Raison du bypass (saisie utilisateur ou détection auto trailer) |
| `lastEncodeOutput` | `String?` | Sortie du dernier encodage |
| `encodeError` | `String?` | Message d'erreur d'encodage |
| `createdAt` | `DateTime` | Date de création |
| `updatedAt` | `DateTime` | Date de mise à jour |

> **Note** : Les anciennes specs référencent `sizeBeforeEncode` / `sizeAfterEncode` — ces champs n'existent pas dans le schéma réel. Les noms corrects sont `originalSizeBytes` et `compressedSizeBytes`.

---

## 7. Phases du pipeline

> Description détaillée du flux de traitement de découverte à l'encodage.

### Phase 1 — Découverte (Fast Scan)

- **Déclencheur** : requête manuelle (`POST /api/libraries/:id/scan`) ou scan automatique (autoScan).
- **Action** : lecture du contenu du répertoire via `walkDir()`.
- **Nouveau fichier** : insertion en base avec statut `UNTESTED`, sauvegarde de `originalSizeBytes` via `fs.stat()`.
- **Fichier existant avec taille modifiée** : reset à `UNTESTED`, effacement des métadonnées deep (duration, height, bitrate, etc.).
- **Progression** : `job.updateProgress(5)` après complétion de walk.

### Phase 2 — Probing (Deep Scan)

- **Worker** : le worker de scan (`queue/worker.ts`) traite les vidéos `UNTESTED`.
- **Action** : exécute `ffprobe` via `execFile` pour extraire résolution, codecs, bitrate, durée.
- **Détection bande-annonce** : si durée < 8 min (480s) → statut `BYPASSED` avec raison `"Bande-annonce (durée < 8 min)"`. Pas d'appel `docker exec stats` pour les bandes-annonces (gain de temps).
- **Mise à jour** : cache des métadonnées mis à jour en base. Passe à la Phase 3.

### Phase 3 — Waterfall Matching

- **Récupération** : fetch des `profileIds` de la bibliothèque (tableau ordonné).
- **Logique** : pour chaque profil (dans l'ordre), vérifie si la vidéo déclenche les règles :
  - Filtres de tags (ex. `+hevc+4k`)
  - Plages de bitrate (`brBracket`)
  - Critères de durée, résolution, taille
- **Fail-closed** : les critères de durée, résolution et bitrate refusent les vidéos sans métadonnées (null = pas de match, au lieu d'ignorer le critère).
- **Match trouvé** : statut → `SHOULD_COMPRESS`, assignation de `matchedProfileId`.
- **Pas de match** : statut → `SIZE_OK`.
- **Re-évaluation** : les vidéos `SIZE_OK` sont incluses dans la requête du matcher pour re-évaluation après changement de profils.

### Phase 4 — Orchestration de la file (BullMQ)

- **Concurrence** : BullMQ configuré avec `concurrency: GlobalSettings.maxConcurrentJobs`.
- **Limite de débit** : `limiter: { max: maxJobsPerHour, duration: 3_600_000 }` — le worker est recréé quand le paramètre change.
- **Fenêtre de planification** : `setInterval(checkScheduleWindow, 60_000)` vérifie la fenêtre toutes les 60s :
  - Heure autorisée → `queue.resume()`
  - Hors fenêtre → `queue.pause()` (les jobs en cours terminent, les nouveaux attendent)
  - Application immédiate après mise à jour des paramètres (pas d'attente du prochain interval)
  - Gestion des fenêtres overnight (startTime > endTime)
- **AutoScan** : `checkAutoScanLibraries()` toutes les 60s — enfile les scans pour les bibliothèques `autoScan=true` selon `scanInterval`.

### Phase 5 — Vérification pré-vol et exécution

Quand BullMQ prend un job :
1. **Vérification de sécurité** : exécute `fs.stat(absolutePath)` et compare la taille avec `originalSizeBytes` en base.
2. **Fichier modifié** : si la taille diffère → abort du job, reset du statut à `UNTESTED`.
3. **Vérification de job actif** : `isEncodeJobActive()` vérifie l'état BullMQ avant suppression/re-enqueue pour éviter les encodages dupliqués.
4. **Génération de commande** : génère la commande Pouille Encoder (`encode` ou `remux`) basée sur `matchedProfileId` via `buildEncodeArgs()`.
5. **Mise à jour du statut** : `COMPRESSING`.
6. **Exécution** : `docker exec -t -e TERM=xterm Pouille-encoder <command> [args]`.
7. **Succès** : mise à jour de `originalSizeBytes` et `compressedSizeBytes`, statut → `SIZE_OK`.
8. **Échec** : statut → `ERROR`, message d'erreur stocké dans `encodeError`.

---

## 8. Navigation frontend

### 🇫🇷 Pages et étiquettes (interface en français)

| Clé de page | Libellé | Composant |
|-------------|--------|-----------|
| `dashboard` | Tableau de bord | `Dashboard.tsx` |
| `libraries` | Bibliothèques | `Libraries.tsx` |
| `library-detail` | (dynamique via route `/libraries/:id`) | `LibraryDetail.tsx` |
| `profiles` | Profils | `Profiles.tsx` |
| `settings` | Paramètres | `Settings.tsx` |
| `encoding` | Encodage | `EncodingMonitor.tsx` |

- **Titre de l'application** : **Pouille Encoder Helper**
- **Router** : `BrowserRouter` avec deep linking (`/`, `/libraries`, `/libraries/:id`, `/profiles`, `/settings`, `/encoding`)
- **Route catch-all** : `*` redirige vers `/`

### ⚠️ Note sur l'i18n

L'interface est majoritairement en français, mais `Libraries.tsx` et `Profiles.tsx` contiennent encore des libellés en anglais ("New Library", "Compression Profiles", etc.). Incohérence mineure à corriger.

---

## 9. Notes opérationnelles

### 🐳 Commandes Docker Compose

| Action | Commande |
|--------|----------|
| **Reset DB** (efface toutes les données) | `docker compose down -v` |
| **Rebuild complet** (sans cache) | `docker compose build --no-cache` |
| **Démarrage normal** | `docker compose up -d` |
| **Logs en temps réel** | `docker compose logs -f` |

### 🔧 Variables d'environnement

| Variable | Description | Défaut |
|----------|-------------|--------|
| `FS_ROOT` | Répertoire racine pour le navigateur de fichiers et la création de bibliothèques | `/video` |
| `REDIS_HOST` | Hôte Redis pour BullMQ | `peh-redis` |
| `DATABASE_URL` | Chemin de la base SQLite | `file:./data/peh.db` |

### 📦 Notes sur le déploiement

- **Schéma DB** : appliqué automatiquement au démarrage via `npx prisma db push` dans la commande docker-compose. ⚠️ Prisma est en `devDependencies` — `npx` le télécharge depuis npm à chaque démarrage (dépendance internet).
- **Redis** : conteneur `peh-redis` dédié, données persistées dans `./data/redis`.
- **Base de données** : SQLite à `./data/app/peh.db` (volume `./data/app:/app/data`).
- **Préfixe conteneur** : `peh-` pour toutes les ressources Docker.
- **Build multi-stage** : frontend Vite build → backend TypeScript compile → image Debian Bookworm-slim de production.
- **FFmpeg/ffprobe** : installés dans l'image de production (`apt-get install -y ffmpeg`).

---

## 10. Journal des changements récents

> Corrections et améliorations apportées au cours des sessions de développement.

### ✅ Session 1 — Audit UX et correctifs

| # | Changement | Détail |
|---|-----------|--------|
| 1 | **Health check** | Implémentation de `useHealthCheck()` — polling `/api/health` toutes les 30s, indicateur visuel dans la sidebar (vert/orange/rouge) |
| 2 | **ConfirmDialog** | Boîte de dialogue de confirmation réutilisable pour suppressions (bibliothèques, profils, vidéos) |
| 3 | **aria-labels** | Ajout d'attributs `aria-label` sur tous les boutons et éléments interactifs sans texte visible |
| 4 | **Loading skeleton** | squelettes de chargement (skeletons) pendant le fetch initial sur Dashboard et Libraries |
| 5 | **Breadcrumb** | Fil d'Ariane sur LibraryDetail pour navigation contextuelle |

### ✅ Session 2 — Migration React Router

| # | Changement | Détail |
|---|-----------|--------|
| 6 | **Deep linking** | Migration vers `BrowserRouter` — routes `/`, `/libraries`, `/libraries/:id`, `/profiles`, `/settings`, `/encoding` |
| 7 | **Navigation navigateur** | Boutons précédent/suivant fonctionnels, URLs partageables |
| 8 | **Redirect 404** | Route catch-all `*` redirige vers `/` |

### ✅ Session 3 — Système de thèmes

| # | Changement | Détail |
|---|-----------|--------|
| 9 | **5 thèmes** | Nord (défaut), Gruvbox Dark, Dracula, Catppuccin Mocha, Solarized Dark |
| 10 | **ThemeSwitcher** | Menu déroulant dans la sidebar avec aperçu et descriptions |
| 11 | **Persistance** | Thème sauvegardé dans `localStorage`, restauré au chargement |
| 12 | **Anti-flash** | Variables CSS par défaut dans `:root` (thème Nord) pour éviter le flash de contenu non stylé |
| 13 | **Variables sémantiques** | Système `--app-*` (base, surface, border, text, success, warning, error, purple) en plus des variables shadcn/ui |

### ✅ Session 4 — Détection de bandes-annonces

| # | Changement | Détail |
|---|-----------|--------|
| 14 | **Trailer bypass automatique** | Vidéos < 8 min détectées via ffprobe → `BYPASSED` avec raison pendant le scan |
| 15 | **Bypass des stats Pouille** | Les bandes-annonces n'engendrent pas d'appel `docker exec stats` (gain de temps) |
| 16 | **Bypass des fichiers modifiés** | Les fichiers dont la taille a changé et qui sont des bandes-annonces sont re-probés et marqués `BYPASSED` |

### ✅ Session 5 — Correctif du matcher

| # | Changement | Détail |
|---|-----------|--------|
| 17 | **Re-évaluation des SIZE_OK** | Le matcher inclut désormais `SIZE_OK` dans sa requête (`status in ['UNTESTED', 'SHOULD_COMPRESS', 'SIZE_OK']`) pour re-évaluer après changement de profils |
| 18 | **Fail-closed sur métadonnées nulles** | Les critères de durée, résolution et bitrate refusent les vidéos sans métadonnées (au lieu d'ignorer le critère) |
| 19 | **Tag filter fail-closed** | `deriveVideoTags` retourne `[]` quand codec+height sont nuls → les filtres de tags non vides ne matchent pas |

### ✅ Session 6 — Validation brBracket

| # | Changement | Détail |
|---|-----------|--------|
| 20 | **Validation frontend** | Champ `brBracket` validé dans le formulaire de profil (format `min:max`, `min < max`) |
| 21 | **Validation backend** | Fonction `validateBrBracket()` dans `index.ts` — rejette les formats invalides avec message d'erreur en français |

### ✅ Session 7 — Intégration FileBrowser

| # | Changement | Détail |
|---|-----------|--------|
| 22 | **Dialog unifié** | FileBrowser fusionné dans un seul dialog (création/édition de bibliothèque) |
| 23 | **Restriction FS_ROOT** | Navigation limitée au répertoire racine configuré (`FS_ROOT` env var) |
| 24 | **Path traversal protection** | `isPathWithinRoot()` vérifie que le chemin résolu est dans la racine |

### ✅ Session 8 — Indicateurs de progression de scan

| # | Changement | Détail |
|---|-----------|--------|
| 25 | **Feedback immédiat** | Le scan déclenche immédiatement un état "scan en cours" dans l'UI |
| 26 | **Polling de progression** | `GET /api/scans/active` retourne les jobs actifs avec `job.progress` (0-100%) |
| 27 | **Progression granulaire** | `job.updateProgress()` appelé à 5% (walk complète), puis par paliers de 5% pendant le traitement |

### ✅ Session 9 — Gardes contre les race conditions

| # | Changement | Détail |
|---|-----------|--------|
| 28 | **Suppression de bibliothèque** | Vérifie les jobs d'encodage actifs avant suppression (HTTP 409 si encodage en cours) |
| 29 | **Suppression de vidéo** | Vérifie `isEncodeJobActive()` avant suppression (HTTP 409 si encodage en cours) |
| 30 | **Restauration de vidéo** | Vérifie `isEncodeJobActive()` avant restauration (HTTP 409 si encodage en cours) |
| 31 | **Re-enqueue sécurisé** | `enqueueVideosForEncoding()` et `enqueueSingleVideo()` sautent les jobs actifs |

### ✅ Session 10 — Application immédiate de la fenêtre de planification

| # | Changement | Détail |
|---|-----------|--------|
| 32 | **checkScheduleWindow()** | Appelée immédiatement après mise à jour des paramètres (pas d'attente du prochain interval de 60s) |
| 33 | **Vérification au démarrage** | `setTimeout(checkScheduleWindow, 5000)` après démarrage pour appliquer la fenêtre sans attendre |
| 34 | **Gestion overnight** | Fenêtres traversant minuit (startTime > endTime) correctement gérées |

### ✅ Session 11 — Correctif des statistiques

| # | Changement | Détail |
|---|-----------|--------|
| 35 | **compressedStats → SIZE_OK** | Les statistiques de compression dans `/api/libraries/:id/videos` utilisent désormais `serializeBigInt()` au lieu de `Number()` pour les tailles |
| 36 | **Cohérence de sérialisation** | `compressedStats.originalSize`, `compressedSize`, `spaceSaved` sérialisés en string (cohérent avec le reste de l'API) |

### ✅ Session 12 — Focus rings adaptés au thème

| # | Changement | Détail |
|---|-----------|--------|
| 37 | **Variable --ring par thème** | Chaque thème définit `--ring` avec une couleur harmonieuse (Nord: cyan, Dracula: violet, etc.) |
| 38 | **Application CSS** | `outline-color: hsl(var(--ring))` sur tous les éléments focusables |

### ✅ Sessions précédentes — Correctifs d'audit critiques

| # | Changement | Détail |
|---|-----------|--------|
| 39 | **maxJobsPerHour actif** | Le worker BullMQ est recréé avec `limiter: { max, duration: 3_600_000 }` quand le paramètre change |
| 40 | **scheduleWindow appliqué** | `setInterval(checkScheduleWindow, 60_000)` + `queue.pause()/resume()` basé sur la fenêtre |
| 41 | **autoScan fonctionnel** | `checkAutoScanLibraries()` toutes les 60s — enfile les scans pour les bibliothèques `autoScan=true` |
| 42 | **Scan worker cleanup** | `scanQueue` singleton avec `removeOnComplete`/`removeOnFail` — plus de fuite mémoire Redis |
| 43 | **Matcher fail-closed** | Les vidéos avec métadonnées nulles ne matchent pas les profils avec critères (au lieu d'ignorer) |
| 44 | **Bypass reason persisté** | Le champ `bypassReason` est envoyé au backend et stocké dans la DB |
| 45 | **404 API explicite** | `app.use('/api', ...)` retourne JSON 404 avant le catch-all HTML |
| 46 | **Élimination des files éphémères** | `scanQueue` singleton exporté depuis `engine.ts` au lieu de `new Queue()` par requête |
| 47 | **Raison de bypass** | Champ `bypassReason` ajouté au schéma Prisma, envoyé depuis l'UI et stocké |

---

## 11. Problèmes connus restants

> Issues identifiées lors du dernier audit, triées par priorité.

### 🔴 Priorité élevée

| ID | Titre | Emplacement | Description |
|----|-------|-------------|-------------|
| **M3** | Perte de précision BigInt→Number dans `/api/stats` | `backend/src/index.ts` — `GET /api/stats` et `GET /api/libraries/:id/stats` | `Number(sizeAgg._sum.originalSizeBytes)` perd la précision au-delà de 2^53 (~9 PB). Les autres endpoints utilisent `serializeBigInt()`. Stratégie incohérente. |
| **M4** | `enqueueVideosForEncoding` supprime les jobs différés | `backend/src/queue/engine.ts` | `encodeQueue.remove(jobId)` supprime les jobs en état `delayed` (mis en attente par le limiter de rate), provoquant un churn et des re-enqueues inutiles. |

### 🟡 Priorité moyenne

| ID | Titre | Emplacement | Description |
|----|-------|-------------|-------------|
| **m1** | Import redondant de `./queue/engine` | `backend/src/index.ts` | `import './queue/engine'` en side-effect est redondant — le named import au-dessus déclenche déjà l'évaluation du module. |
| **m2** | EncodingMonitor — cartes de statut sans activation Space | `app/src/components/pages/EncodingMonitor.tsx` | Les cartes de filtre de statut ne sont pas activables au clavier (pas de `onKeyDown` pour la touche Space). Manque d'accessibilité. |
| **m3** | Tailwind config référence des variables CSS `--sidebar-*` non définies | `app/tailwind.config.js` | `sidebar.DEFAULT: "hsl(var(--sidebar-background))"` etc. — les variables `--sidebar-*` ne sont définies dans aucun thème. Le système utilise `--app-*` à la place. Code mort dans la config Tailwind. |
| **m4** | FORCE_COMPRESS sans profil enfile un job condamné | `backend/src/index.ts` — `POST /api/videos/override-bulk` | Si `FORCE_COMPRESS` est activé sans `matchedProfileId` et que la bibliothèque n'a aucun profil assigné, la vidéo est mise à `FORCE_COMPRESS` avec `matchedProfileId: null` → le job d'encodage échoue immédiatement (`"Video has no matched profile"`). |
| **m5** | `parsePouilleSize` — perte de précision BigInt→Number pour TB/PB | `backend/src/queue/worker.ts` | `Number(multipliers[unit])` pour T (1099511627776n) et P (1125899906842624n) perd la précision car ces valeurs dépassent `Number.MAX_SAFE_INTEGER`. Le calcul `value * multiplier` peut être incorrect pour les très gros fichiers. |

### 🟢 Priorité basse

| ID | Titre | Emplacement | Description |
|----|-------|-------------|-------------|
| **d1** | Recréation du limiter de rate sans feedback utilisateur | `backend/src/queue/engine.ts` — `setEncodeRateLimit()` | Quand le worker ne peut pas être recréé immédiatement (jobs actifs), `pendingWorkerRecreation = true` est posé mais aucun feedback n'est renvoyé au frontend. L'utilisateur ne sait pas que sa modification sera appliquée plus tard. |

### 📝 Autres observations mineures (non bloquantes)

| ID | Titre | Description |
|----|-------|-------------|
| — | CQ validation mismatch | Frontend max=30, backend max=51. L'UI empêche les valeurs > 30 mais l'API accepte jusqu'à 51. |
| — | Bouton "Réinclure" force l'encodage | Le bouton "Réinclure" met `FORCE_COMPRESS` au lieu de simplement retirer le bypass. Comportement surprenant pour l'utilisateur. |
| — | `getProfileById` non utilisé | Fonction exportée de `useAppState.ts` mais jamais consommée par un composant. Code mort. |
| — | `lastScan` dans le type frontend | `app/src/types/index.ts` déclare `lastScan?: Date` — désormais correct car le champ existe dans le schéma Prisma. |
| — | `kimi-plugin-inspect-react` en production | `app/vite.config.ts` utilise un outil de dev/inspection dans le build de production. |
| — | `app/package.json` nommé "my-app" | Reste de scaffolding, devrait être "peh-frontend". |
| — | `nginx.conf` mort | Fichier présent mais jamais référencé par Dockerfile ou docker-compose.yml. |
| — | `libc6` redondant dans Dockerfile | `node:22-slim` inclut déjà libc6. |
| — | `require()` dans worker.ts | `require('../queue/engine')` au lieu d'un import top-level — pas de dépendance circulaire justifiant cela. |
| — | Progress toujours 0 | `executeEncodeJob` n'appelle jamais `job.updateProgress()` — le champ `progress` est toujours 0 dans l'API. |
| — | Timeout d'encodage 24h | Un encodage bloqué occupe un slot worker pendant 24h avant timeout. |
| — | `restoreVideo` ne nettoie pas `matchedProfileId` | Après restauration, le profil matché précédent est conservé même s'il n'est plus assigné à la bibliothèque. |
| **T1** | Gap entre `deriveVideoTags` et le système de tags complet de Pouille Encoder | `backend/src/services/matcher.ts` — `deriveVideoTags()` | `deriveVideoTags()` ne génère que les tags **codec** et **résolution** (hauteur → `4k`, `1080p`, etc.). Pouille Encoder supporte également les tags **dynamic range** (`sdr`, `hdr`, `hdr10`, `hdr10plus`, `hdr10dolby`) et **bit depth** (`8`, `10`, `12`). Si un utilisateur configure un profil avec un `tagFilter` comme `+sdr`, `-hdr`, ou `+10`, PEH ne dérivera pas ces tags → le matcher ne matchera **pas** la vidéo, alors que Pouille Encoder l'aurait matchée. **Fix** : étendre `deriveVideoTags()` pour détecter HDR/SDR via les champs ffprobe `color_transfer`, `color_primaries`, `pix_fmt` et le bit depth via `bits_per_raw_sample`. |

---

## 12. Feuille de route future

### 🔴 Priorité haute — Correction de bugs

#### H1. Perte de précision BigInt dans les endpoints de statistiques
- **Problème** : `GET /api/stats` et `GET /api/libraries/:id/stats` utilisent `Number()` pour convertir les BigInt, perdant la précision au-delà de 2^53.
- **Solution** : Utiliser `serializeBigInt()` pour `totalOriginalSize`, `totalCompressedSize`, `totalSpaceSaved` et `totalSize`.
- **Impact** : Mettre à jour les types frontend (`string | number`) et les fonctions d'affichage (`formatSize`).
- **Fichiers** : `backend/src/index.ts`, `app/src/types/index.ts`, `app/src/lib/utils.ts`

#### H2. Churn des jobs différés dans `enqueueVideosForEncoding`
- **Problème** : `encodeQueue.remove(jobId)` supprime les jobs `delayed` (mis en attente par le limiter), qui sont ensuite re-enfilés — cycle inutile.
- **Solution** : Vérifier l'état du job avant de le supprimer. Ne supprimer que les jobs `completed`, `failed`, ou `waiting`. Conserver les jobs `delayed` et `active`.
- **Impact** : Réduction de la charge Redis et évite de réinitialiser le délai du limiter.
- **Fichiers** : `backend/src/queue/engine.ts`

### 🟡 Priorité moyenne — Qualité et robustesse

#### M1. Nettoyage des variables `--sidebar-*` dans Tailwind
- **Problème** : `tailwind.config.js` référence `--sidebar-background`, `--sidebar-foreground`, etc. qui ne sont jamais définies.
- **Solution** : Supprimer la section `sidebar` de la config Tailwind (l'application utilise `--app-*` à la place).
- **Fichiers** : `app/tailwind.config.js`

#### M2. Validation de FORCE_COMPRESS sans profil
- **Problème** : `FORCE_COMPRESS` sans profil assigné enfile un job qui échoue immédiatement.
- **Solution** : Si `FORCE_COMPRESS` et aucun profil disponible, retourner une erreur 400 `"Aucun profil n'est assigné à cette bibliothèque"` au lieu d'enfiler.
- **Fichiers** : `backend/src/index.ts` — `POST /api/videos/override-bulk` et `POST /api/videos/:id/override`

#### M3. Précision de `parsePouilleSize` pour les unités TB/PB
- **Problème** : `Number(multipliers[unit])` pour T et P dépasse `Number.MAX_SAFE_INTEGER`.
- **Solution** : Convertir `value` et `multiplier` en BigInt avant la multiplication : `BigInt(Math.round(value)) * multipliers[unit]`. Ou utiliser une approche par étapes (KB → MB → GB → TB avec vérification progressive).
- **Fichiers** : `backend/src/queue/worker.ts`

#### M4. Import redondant de `./queue/engine`
- **Problème** : `import './queue/engine'` en side-effect est redondant.
- **Solution** : Supprimer la ligne `import './queue/engine'` (le named import au-dessus suffit).
- **Fichiers** : `backend/src/index.ts`

### 🟢 Priorité basse — Accessibilité et UX

#### L1. Activation par touche Space dans EncodingMonitor
- **Problème** : Les cartes de filtre de statut ne sont pas activables au clavier.
- **Solution** : Ajouter `role="button"`, `tabIndex={0}`, et `onKeyDown` gérant `Space` et `Enter` sur les cartes de filtre.
- **Fichiers** : `app/src/components/pages/EncodingMonitor.tsx`

#### L2. Feedback pour recréation différée du limiter de rate
- **Problème** : Quand `setEncodeRateLimit()` ne peut pas recréer le worker immédiatement, l'utilisateur n'est pas informé.
- **Solution** : Retourner un statut `{ applied: boolean, pending: boolean }` depuis l'API et afficher un toast informatif dans le frontend.
- **Fichiers** : `backend/src/index.ts`, `backend/src/queue/engine.ts`, `app/src/components/pages/Settings.tsx`

### 💡 Idées d'évolution future

#### Idée 1. Code splitting et lazy loading
- **Objectif** : Réduire le bundle initial en chargeant les pages à la demande.
- **Approche** : `React.lazy()` + `Suspense` pour `EncodingMonitor`, `LibraryDetail`, `Profiles`, `Settings`.
- **Bénéfice** : Chargement initial plus rapide, surtout sur le Dashboard.

#### Idée 2. Option de thème clair
- **Objectif** : Ajouter un thème clair (light mode) pour les environnements lumineux.
- **Approche** : Définir un thème `nord-light` ou `solarized-light` avec les mêmes variables mais des valeurs HSL claires. Adapter `useTheme()` pour gérer le mode.
- **Bénéfice** : Confort visuel en journée, accessibilité.

#### Idée 3. Lien "Skip to content"
- **Objectif** : Navigation au clavier — sauter directement au contenu principal.
- **Approche** : Ajouter un lien caché `<a href="#main-content" class="sr-only focus:not-sr-only">Aller au contenu</a>` en haut du `Layout`.
- **Bénéfice** : Accessibilité WCAG 2.1 (critère 2.4.1).

#### Idée 4. WebSocket pour mises à jour temps réel
- **Objectif** : Remplacer le polling (5s pour jobs, 30s pour health) par des événements push.
- **Approche** : `ws` ou `socket.io` côté backend, émettant sur `job.completed`, `job.failed`, `scan.progress`, `health.change`.
- **Bénéfice** : Réduction de la charge réseau, mises à jour instantanées, meilleure UX.

#### Idée 5. Option de re-scan forcé
- **Objectif** : Permettre de re-scanner une bibliothèque même si les fichiers n'ont pas changé (re-probe tous les fichiers).
- **Approche** : Ajouter un paramètre `?force=true` à `POST /api/libraries/:id/scan` qui ignore la comparaison de taille et re-probe tous les fichiers.
- **Bénéfice** : Utile après modification de profils ou pour récupérer des métadonnées manquantes.

#### Idée 6. Sélecteur de type de profil (ENCODE/REMUX) dans l'UI
- **Objectif** : Permettre la création de profils REMUX depuis l'interface.
- **Approche** : Ajouter un `Select` ENCODE/REMUX dans le formulaire de profil de `Profiles.tsx`.
- **Bénéfice** : Accès complet aux fonctionnalités de Pouille Encoder.

#### Idée 7. Barre de progression d'encodage
- **Objectif** : Afficher une vraie progression pendant l'encodage.
- **Approche** : Parser la sortie stderr de FFmpeg (via Pouille Encoder) pour extraire `frame=` et `time=`, calculer le pourcentage, appeler `job.updateProgress()`.
- **Bénéfice** : Feedback visuel pendant les longs encodages.

#### Idée 8. Historique des scans
- **Objectif** : Visualiser l'historique des scans par bibliothèque (date, durée, fichiers ajoutés/supprimés).
- **Approche** : Stocker les résultats de scan dans une table `ScanHistory` (jobId, libraryId, startedAt, completedAt, stats).
- **Bénéfice** : Audit et debugging des scans automatiques.

#### Idée 9. Nettoyage des fichiers morts
- **Objectif** : Supprimer `nginx.conf`, corriger les noms de packages (`my-app` → `peh-frontend`), retirer `kimi-plugin-inspect-react` du build prod, supprimer `libc6` du Dockerfile.
- **Bénéfice** : Codebase plus propre, moins de confusion.

#### Idée 10. Documentation API (OpenAPI/Swagger)
- **Objectif** : Générer une documentation interactive de l'API.
- **Approche** : `swagger-jsdoc` ou annotation manuelle, servi sur `/api/docs`.
- **Bénéfice** : Facilite l'intégration et le debugging.

#### Idée 11. Étendre `deriveVideoTags` pour supporter les tags HDR/SDR et bit depth (alignement avec Pouille Encoder)
- **Objectif** : Combler le gap entre les tags générés par PEH et le système complet de tags de Pouille Encoder.
- **Problème** : `deriveVideoTags()` ne génère actuellement que les tags codec (`hevc`, `h264`, …) et résolution (`4k`, `1080p`, …). Les tags dynamic range (`sdr`, `hdr`, `hdr10`, `hdr10plus`, `hdr10dolby`) et bit depth (`8`, `10`, `12`) ne sont pas dérivés. Un profil avec `tagFilter: "+sdr"` ou `"-hdr"` ou `"+10"` ne matchera donc aucune vidéo.
- **Approche** :
  1. Étendre le probing ffprobe dans `queue/worker.ts` pour capturer `color_transfer`, `color_primaries`, `pix_fmt`, et `bits_per_raw_sample`.
  2. Stocker ces champs dans le modèle `Video` (nouveaux champs Prisma : `colorTransfer`, `colorPrimaries`, `pixFmt`, `bitDepth`).
  3. Mettre à jour `deriveVideoTags()` dans `matcher.ts` pour générer les tags dynamic range et bit depth :
     - **SDR** : `color_transfer` ∈ `{bt709, smpte170m, smpte240m}` ou `pix_fmt` contient `yuv420p` sans `p10le`.
     - **HDR10** : `color_transfer` = `smpte2084` (PQ).
     - **HDR10+** : présence de metadata HDR10+ dynamiques (détecté via side_data ffprobe).
     - **HDR10 Dolby** : `color_transfer` = `dolby_vision` ou présence de side_data Dolby Vision.
     - **Bit depth** : `bits_per_raw_sample` ou inféré depuis `pix_fmt` (ex. `yuv420p10le` → 10).
  4. Mettre à jour le fail-closed : si `colorTransfer`/`bitDepth` sont nuls, les tags HDR/SDR/bit depth ne sont pas générés (mais codec/résolution continuent de fonctionner).
- **Bénéfice** : Alignement complet avec Pouille Encoder, support des filtres `+sdr`, `-hdr`, `+10`, etc.

---

## 📊 Résumé de l'état du projet

| Métrique | Valeur |
|----------|--------|
| Bugs critiques restants | 0 (tous résolus dans les sessions précédentes) |
| Issues de priorité haute | 2 (M3, M4) |
| Issues de priorité moyenne | 5 (m1-m5) |
| Issues de priorité basse | 2 (d1, L1) |
| Observations mineures | ~13 (dont T1 : gap deriveVideoTags) |
| Thèmes disponibles | 5 (Nord, Gruvbox, Dracula, Catppuccin, Solarized) |
| Pages frontend | 6 (Dashboard, Libraries, LibraryDetail, Profiles, Settings, Encoding) |
| Endpoints API | 24 |

---

*Document vivant — à mettre à jour à chaque session de développement.*