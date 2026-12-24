import { prisma } from '../config/prisma';

// Safe JSON parse for profileIds with fallback
export function parseProfileIds(raw: string): string[] {
    try {
        return JSON.parse(raw || '[]');
    } catch {
        console.warn('[Matcher] Invalid profileIds JSON:', raw);
        return [];
    }
}

/**
 * Fetch a library's profiles ordered by the library's profileIds waterfall order.
 */
export async function getOrderedProfiles(profileIds: string[]) {
    if (!profileIds.length) return [];
    const profiles = await prisma.compressionProfile.findMany({
        where: { id: { in: profileIds } },
    });
    const order = new Map<string, number>();
    profileIds.forEach((id, index) => order.set(id, index));
    profiles.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
    return profiles;
}

/**
 * Parse a bitrate bracket string (e.g. "10000:16000") into { min, max } kbps values.
 * Format: "min:max" where either side can be omitted.
 */
export function parseBitrateBracket(bracket?: string | null): { min: number | null; max: number | null } {
    if (!bracket) return { min: null, max: null };
    const parts = bracket.split(':');
    return {
        min: parts[0] ? parseInt(parts[0]) : null,
        max: parts.length > 1 && parts[1] ? parseInt(parts[1]) : null,
    };
}

/**
 * Parse a tag filter string (e.g. "+hevc+4k,-hdr").
 */
function parseTagFilter(tagFilter?: string | null): { require: boolean; tag: string }[][] {
    if (!tagFilter) return [];
    return tagFilter.split(',').map(group => {
        const tags = group.split(/(?=[+-])/).filter(Boolean);
        return tags.map(tag => ({
            require: tag.startsWith('+'),
            tag: tag.substring(1),
        }));
    });
}

/**
 * Derive tags from video metadata to match against a profile's tagFilter.
 * Uses the tags reported by Pouille Encoder (videoTags) when available.
 */
function deriveVideoTags(video: {
    videoCodec?: string | null;
    width?: number | null;
    height?: number | null;
    videoTags?: string | null;
}): string[] {
    const tags: string[] = [];

    if (video.videoTags) {
        for (const t of video.videoTags.split(/\s+/)) {
            if (t) tags.push(t.toLowerCase());
        }
    }

    // Codec tag (lowercase)
    if (video.videoCodec) {
        tags.push(video.videoCodec.toLowerCase());
    }

    // Resolution tier tags
    const h = video.height || 0;
    if (h >= 4320) tags.push('8k');
    else if (h >= 2160) tags.push('4k');
    else if (h >= 1440) tags.push('1440p');
    else if (h >= 1080) tags.push('1080p');
    else if (h >= 720) tags.push('720p');
    else if (h >= 576) tags.push('576p');
    else if (h >= 480) tags.push('480p');

    return Array.from(new Set(tags));
}

/**
 * Check if a video matches a single tag filter group.
 * A group matches if ALL required (+) tags are present and NO forbidden (-) tags are present.
 */
function matchesTagGroup(videoTags: string[], group: { require: boolean; tag: string }[]): boolean {
    for (const constraint of group) {
        const tagLower = constraint.tag.toLowerCase();
        const hasTag = videoTags.some(vt => vt.toLowerCase() === tagLower);
        if (constraint.require && !hasTag) return false; // required tag missing
        if (!constraint.require && hasTag) return false;  // forbidden tag present
    }
    return true;
}

/**
 * Check if a video matches a profile's tag filter.
 * A video matches if it matches AT LEAST ONE group (OR between groups, AND within a group).
 */
function matchesTagFilter(videoTags: string[], tagFilter: string): boolean {
    const groups = parseTagFilter(tagFilter);
    if (groups.length === 0) return true; // no filter = matches everything
    return groups.some(group => matchesTagGroup(videoTags, group));
}

export interface MatchableVideo {
    duration?: number | null;
    width?: number | null;
    height?: number | null;
    originalSizeBytes: bigint;
    compressedSizeBytes?: bigint | null;
    bitrate?: bigint | null;
    videoCodec?: string | null;
    videoTags?: string | null;
}

export interface MatchableProfile {
    id: string;
    name: string;
    minDuration?: number | null;
    maxDuration?: number | null;
    minResolution?: number | null;
    maxResolution?: number | null;
    minSize?: number | null;
    maxSize?: number | null;
    brBracket?: string | null;
    tagFilter?: string | null;
    forceEncode: boolean;
}

export interface CriteriaResult {
    matches: boolean;
    reasons: string[];
    rejections: string[];
}

function effectiveHeight(video: MatchableVideo): number | null {
    return video.height || (video.width ? Math.round(video.width * 9 / 16) : null);
}

function effectiveBitrateKbps(video: MatchableVideo, useCompressed: boolean): number | null {
    const currentSize = useCompressed
        ? (video.compressedSizeBytes ?? video.originalSizeBytes)
        : video.originalSizeBytes;
    if (video.duration && video.duration > 0) {
        return (Number(currentSize) * 8) / 1000 / video.duration;
    }
    return video.bitrate ? Number(video.bitrate) / 1000 : null;
}

/**
 * "House" PEH criteria that do not exist as native Pouille flags:
 * duration, size (MB) and resolution bounds. Evaluated on the metadata reported
 * by Pouille (fail-closed when the metadata is missing).
 */
export function evaluateHouseCriteria(video: MatchableVideo, profile: MatchableProfile): CriteriaResult {
    if (profile.forceEncode) {
        return { matches: true, reasons: ['encodage forcé (forceEncode)'], rejections: [] };
    }
    const reasons: string[] = [];
    const rejections: string[] = [];
    let matches = true;

    const videoHeight = effectiveHeight(video);
    const videoSizeMb = Number(video.originalSizeBytes) / (1024 * 1024);

    if (profile.minDuration != null) {
        if (video.duration == null || video.duration < profile.minDuration) {
            matches = false;
            rejections.push(`durée ${video.duration != null ? Math.round(video.duration) + ' s' : 'inconnue'} < minimum ${profile.minDuration} s`);
        } else {
            reasons.push(`durée ${Math.round(video.duration)} s ≥ ${profile.minDuration} s`);
        }
    }
    if (profile.maxDuration != null) {
        if (video.duration == null || video.duration > profile.maxDuration) {
            matches = false;
            rejections.push(`durée ${video.duration != null ? Math.round(video.duration) + ' s' : 'inconnue'} > maximum ${profile.maxDuration} s`);
        } else {
            reasons.push(`durée ${Math.round(video.duration)} s ≤ ${profile.maxDuration} s`);
        }
    }
    if (profile.minResolution != null) {
        if (videoHeight == null || videoHeight < profile.minResolution) {
            matches = false;
            rejections.push(`résolution ${videoHeight != null ? videoHeight + 'p' : 'inconnue'} < minimum ${profile.minResolution}p`);
        } else {
            reasons.push(`résolution ${videoHeight}p ≥ ${profile.minResolution}p`);
        }
    }
    if (profile.maxResolution != null) {
        if (videoHeight == null || videoHeight > profile.maxResolution) {
            matches = false;
            rejections.push(`résolution ${videoHeight != null ? videoHeight + 'p' : 'inconnue'} > maximum ${profile.maxResolution}p`);
        } else {
            reasons.push(`résolution ${videoHeight}p ≤ ${profile.maxResolution}p`);
        }
    }
    if (profile.minSize != null) {
        if (videoSizeMb < profile.minSize) {
            matches = false;
            rejections.push(`taille ${videoSizeMb.toFixed(0)} Mo < minimum ${profile.minSize} Mo`);
        } else {
            reasons.push(`taille ${videoSizeMb.toFixed(0)} Mo ≥ ${profile.minSize} Mo`);
        }
    }
    if (profile.maxSize != null) {
        if (videoSizeMb > profile.maxSize) {
            matches = false;
            rejections.push(`taille ${videoSizeMb.toFixed(0)} Mo > maximum ${profile.maxSize} Mo`);
        } else {
            reasons.push(`taille ${videoSizeMb.toFixed(0)} Mo ≤ ${profile.maxSize} Mo`);
        }
    }

    return { matches, reasons, rejections };
}

/**
 * Évalue uniquement le `tagFilter` d'un profil sur les métadonnées de la vidéo
 * (tags Pouille stockés + codec/résolution dérivés).
 */
export function evaluateTagFilterInPeh(video: MatchableVideo, profile: MatchableProfile): CriteriaResult {
    const reasons: string[] = [];
    const rejections: string[] = [];
    let matches = true;

    if (profile.tagFilter) {
        const videoTags = deriveVideoTags(video);
        if (!matchesTagFilter(videoTags, profile.tagFilter)) {
            matches = false;
            rejections.push(`tags [${videoTags.join(' ') || 'aucun'}] ne correspondent pas à ${profile.tagFilter}`);
        } else {
            reasons.push(`tags compatibles avec ${profile.tagFilter}`);
        }
    }

    return { matches, reasons, rejections };
}

/**
 * Evaluate the filter criteria that Pouille also supports (brBracket, tagFilter)
 * directly from DB metadata. Used by the manual re-match route; the automatic
 * scan delegates these to Pouille (`encode --dryrun`).
 */
export function evaluateFiltersInPeh(video: MatchableVideo, profile: MatchableProfile): CriteriaResult {
    const reasons: string[] = [];
    const rejections: string[] = [];
    let matches = true;

    if (profile.brBracket) {
        const bracket = parseBitrateBracket(profile.brBracket);
        const kbps = effectiveBitrateKbps(video, false);
        if (bracket.min != null && (kbps == null || kbps < bracket.min)) {
            matches = false;
            rejections.push(`bitrate ${kbps != null ? Math.round(kbps) + ' Kbps' : 'inconnu'} < minimum ${bracket.min} Kbps`);
        }
        if (bracket.max != null && (kbps == null || kbps >= bracket.max)) {
            matches = false;
            rejections.push(`bitrate ${kbps != null ? Math.round(kbps) + ' Kbps' : 'inconnu'} ≥ maximum ${bracket.max} Kbps`);
        }
        if (matches && kbps != null) {
            reasons.push(`bitrate ${Math.round(kbps)} Kbps dans la plage ${profile.brBracket}`);
        }
    }

    const tag = evaluateTagFilterInPeh(video, profile);
    if (!tag.matches) {
        matches = false;
        rejections.push(...tag.rejections);
    } else {
        reasons.push(...tag.reasons);
    }

    return { matches, reasons, rejections };
}

/**
 * For an already-processed video: re-check the profile's source criteria
 * (duration, resolution, ORIGINAL size, tagFilter) on the stored metadata,
 * then only apply the retry rule (forceEncode or effective compressed bitrate
 * still inside brBracket). This prevents a 4K video from being re-selected by
 * a "1080p / -4k" profile just because its compressed bitrate is still high.
 */
export function evaluateProcessedVideo(
    video: MatchableVideo,
    profiles: MatchableProfile[],
): { profileId: string; reason: string } | null {
    const kbps = effectiveBitrateKbps(video, true);
    for (const profile of profiles) {
        if (profile.forceEncode) {
            return { profileId: profile.id, reason: `Profil « ${profile.name} » : ré-encodage forcé (forceEncode)` };
        }

        const house = evaluateHouseCriteria(video, profile);
        if (!house.matches) continue;

        const tag = evaluateTagFilterInPeh(video, profile);
        if (!tag.matches) continue;

        if (profile.brBracket) {
            const bracket = parseBitrateBracket(profile.brBracket);
            const within = (bracket.min == null || (kbps != null && kbps >= bracket.min))
                && (bracket.max == null || (kbps != null && kbps < bracket.max));
            if (within) {
                const reasons = [
                    ...house.reasons,
                    ...tag.reasons,
                    `bitrate effectif ${kbps != null ? Math.round(kbps) : '?'} Kbps encore dans la plage ${profile.brBracket} Kbps`,
                ];
                return {
                    profileId: profile.id,
                    reason: `Profil « ${profile.name} » : ${reasons.join(' · ')}`,
                };
            }
        }
    }
    return null;
}

/**
 * Run the waterfall matching logic for all UNTESTED videos in a library.
 * (Manual re-match route — the automatic scan delegates filters to Pouille.)
 */
export async function matchLibraryVideos(libraryId: string): Promise<{
    matched: number;
    noProfile: number;
    errors: number;
}> {
    console.log(`[Matcher] Running waterfall matching for library ${libraryId}`);

    const library = await prisma.library.findUnique({ where: { id: libraryId } });
    if (!library) {
        throw new Error(`Library ${libraryId} not found`);
    }

    const profileIds = parseProfileIds(library.profileIds);
    const profiles = await getOrderedProfiles(profileIds);

    const videos = await prisma.video.findMany({
        where: {
            libraryId,
            status: { in: ['UNTESTED', 'SHOULD_COMPRESS', 'SIZE_OK', 'NO_PROFILE'] },
        },
    });

    let matched = 0;
    let noProfile = 0;
    let errors = 0;

    for (const video of videos) {
        try {
            const result = matchVideoAgainstProfiles(video, profiles);

            if (result.matched) {
                await prisma.video.update({
                    where: { id: video.id },
                    data: {
                        status: 'SHOULD_COMPRESS',
                        matchedProfileId: result.profileId,
                        matchReason: result.reason,
                    },
                });
                matched++;
            } else {
                await prisma.video.update({
                    where: { id: video.id },
                    data: {
                        status: 'NO_PROFILE',
                        matchedProfileId: null,
                        matchReason: null,
                    },
                });
                noProfile++;
            }
        } catch (err) {
            console.error(`[Matcher] Error matching video ${video.id}:`, err);
            await prisma.video.update({
                where: { id: video.id },
                data: { status: 'ERROR', encodeError: err instanceof Error ? err.message : 'Match error' },
            });
            errors++;
        }
    }

    console.log(`[Matcher] Library ${libraryId}: ${matched} matched, ${noProfile} no_profile, ${errors} errors`);
    return { matched, noProfile, errors };
}

/**
 * Match a single video against an ordered list of profiles (waterfall).
 */
export function matchVideoAgainstProfiles(
    video: MatchableVideo,
    profiles: MatchableProfile[],
): { matched: boolean; profileId: string | null; reason: string | null } {
    if (profiles.length === 0) {
        return { matched: false, profileId: null, reason: null };
    }

    const hasBeenProcessed = video.compressedSizeBytes != null;
    if (hasBeenProcessed) {
        const retry = evaluateProcessedVideo(video, profiles);
        return retry
            ? { matched: true, profileId: retry.profileId, reason: retry.reason }
            : { matched: false, profileId: null, reason: null };
    }

    for (const profile of profiles) {
        if (profile.forceEncode) {
            return { matched: true, profileId: profile.id, reason: `Profil « ${profile.name} » : encodage forcé (forceEncode)` };
        }
        const house = evaluateHouseCriteria(video, profile);
        if (!house.matches) continue;
        const filters = evaluateFiltersInPeh(video, profile);
        if (!filters.matches) continue;
        const reasons = [...house.reasons, ...filters.reasons];
        return {
            matched: true,
            profileId: profile.id,
            reason: `Profil « ${profile.name} » : ${reasons.join(' · ') || 'critères satisfaits'}`,
        };
    }

    return { matched: false, profileId: null, reason: null };
}
