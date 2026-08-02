import { prisma } from '../config/prisma';

// Safe JSON parse for profileIds with fallback
function parseProfileIds(raw: string): string[] {
    try {
        return JSON.parse(raw || '[]');
    } catch {
        console.warn('[Matcher] Invalid profileIds JSON:', raw);
        return [];
    }
}


/**
 * Parse a bitrate bracket string (e.g. "10000:16000") into { min, max } kbps values.
 * Format: "min:max" where either side can be omitted.
 * Examples: ":16000" → { min: null, max: 16000 }, "5000:" → { min: 5000, max: null }
 */
function parseBitrateBracket(bracket?: string | null): { min: number | null; max: number | null } {
    if (!bracket) return { min: null, max: null };
    const parts = bracket.split(':');
    return {
        min: parts[0] ? parseInt(parts[0]) : null,
        max: parts.length > 1 && parts[1] ? parseInt(parts[1]) : null,
    };
}

/**
 * Parse a tag filter string (e.g. "+hevc+4k,-hdr").
 * Each group is comma-separated. Each group contains tags prefixed with + or -.
 * Returns an array of groups, each group being an array of { require: bool, tag: string }.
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
 * Tags include: codec, dynamic range, resolution tier, bit depth.
 */
function deriveVideoTags(video: {
    videoCodec?: string | null;
    width?: number | null;
    height?: number | null;
}): string[] {
    const tags: string[] = [];
    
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

    return tags;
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

/**
 * Run the waterfall matching logic for all UNTESTED videos in a library.
 * 
 * For each video:
 * 1. Fetch the library's ordered profile IDs
 * 2. Test each profile in order (waterfall)
 * 3. First matching profile wins → set SHOULD_COMPRESS + matchedProfileId
 * 4. No profile matches → set SIZE_OK
 * 
 * Also processes SHOULD_COMPRESS videos whose library profiles have changed,
 * re-evaluating them from scratch.
 * 
 * Returns a summary of changes.
 */
export async function matchLibraryVideos(libraryId: string): Promise<{
    matched: number;
    sizeOk: number;
    errors: number;
}> {
    console.log(`[Matcher] Running waterfall matching for library ${libraryId}`);

    // Fetch the library with its profile IDs
    const library = await prisma.library.findUnique({ where: { id: libraryId } });
    if (!library) {
        throw new Error(`Library ${libraryId} not found`);
    }

    const profileIds = parseProfileIds(library.profileIds);
    
    // Fetch the profiles in order
    const profiles = profileIds.length > 0
        ? await prisma.compressionProfile.findMany({
            where: { id: { in: profileIds } },
            orderBy: { createdAt: 'asc' },
        })
        : [];

    // Build profile order map (position in the waterfall)
    const profileOrder = new Map<string, number>();
    profileIds.forEach((id, index) => profileOrder.set(id, index));

    // Sort profiles by their position in the library's profileIds array
    profiles.sort((a, b) => (profileOrder.get(a.id) ?? Infinity) - (profileOrder.get(b.id) ?? Infinity));

    // Find videos that need matching: UNTESTED + SHOULD_COMPRESS (re-evaluate) + SIZE_OK (re-evaluate after profile changes)
    const videos = await prisma.video.findMany({
        where: {
            libraryId,
            status: { in: ['UNTESTED', 'SHOULD_COMPRESS', 'SIZE_OK'] },
        },
    });

    let matched = 0;
    let sizeOk = 0;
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
                    },
                });
                matched++;
            } else {
                await prisma.video.update({
                    where: { id: video.id },
                    data: {
                        status: 'SIZE_OK',
                        matchedProfileId: null,
                    },
                });
                sizeOk++;
            }
        } catch (err) {
            console.error(`[Matcher] Error matching video ${video.id}:`, err);
            await prisma.video.update({
                where: { id: video.id },
                data: { status: 'ERROR' },
            });
            errors++;
        }
    }

    console.log(`[Matcher] Library ${libraryId}: ${matched} matched, ${sizeOk} size_ok, ${errors} errors`);
    return { matched, sizeOk, errors };
}

/**
 * Match a single video against an ordered list of profiles (waterfall).
 * Returns the first matching profile, or null if none match.
 */
export function matchVideoAgainstProfiles(
    video: {
        duration?: number | null;
        width?: number | null;
        height?: number | null;
        originalSizeBytes: bigint;
        compressedSizeBytes?: bigint | null;
        bitrate?: bigint | null;
        videoCodec?: string | null;
    },
    profiles: {
        id: string;
        minDuration?: number | null;
        maxDuration?: number | null;
        minResolution?: number | null;
        maxResolution?: number | null;
        minSize?: number | null;
        maxSize?: number | null;
        brBracket?: string | null;
        tagFilter?: string | null;
        forceEncode: boolean;
    }[],
): { matched: boolean; profileId: string | null } {
    // No profiles assigned → everything is SIZE_OK
    if (profiles.length === 0) {
        return { matched: false, profileId: null };
    }

    // Decision is based on the CURRENT state of the file:
    // - never processed → current size = original size
    // - already compressed/remuxed → current size = compressed size, and the
    //   effective bitrate (size / duration) drives retry decisions.
    const hasBeenProcessed = video.compressedSizeBytes != null;
    const currentSizeBytes = video.compressedSizeBytes ?? video.originalSizeBytes;
    const videoSizeMb = Number(currentSizeBytes) / (1024 * 1024);
    const videoBitrateKbps = video.duration && video.duration > 0
        ? (Number(currentSizeBytes) * 8) / 1000 / video.duration
        : (video.bitrate ? Number(video.bitrate) / 1000 : null);
    const videoHeight = video.height || (video.width ? Math.round(video.width * 9 / 16) : null);
    const videoTags = deriveVideoTags(video);

    for (const profile of profiles) {
        // Already-processed file: only re-attempt when its effective bitrate is
        // still above the profile's threshold (brBracket), or forceEncode is set.
        // The other filters were already satisfied at first processing; re-applying
        // them (e.g. minSize on a compressed file) would cause endless re-encodes.
        if (hasBeenProcessed) {
            let retry = profile.forceEncode;
            if (!retry && profile.brBracket) {
                const bracket = parseBitrateBracket(profile.brBracket);
                retry = (bracket.min == null || (videoBitrateKbps != null && videoBitrateKbps >= bracket.min))
                     && (bracket.max == null || (videoBitrateKbps != null && videoBitrateKbps < bracket.max));
            }
            if (retry) return { matched: true, profileId: profile.id };
            continue;
        }

        let matches = true;

        // Duration filter — FAIL-CLOSED: if a duration criterion is set but the video
        // has no duration metadata, the profile does NOT match (avoids false positives
        // on UNTESTED videos whose metadata was cleared after a file-size change).
        if (profile.minDuration != null && (video.duration == null || video.duration < profile.minDuration)) {
            matches = false;
        }
        if (matches && profile.maxDuration != null && (video.duration == null || video.duration >= profile.maxDuration)) {
            matches = false;
        }

        // Resolution filter — FAIL-CLOSED (same rationale)
        if (profile.minResolution != null && (videoHeight == null || videoHeight < profile.minResolution)) {
            matches = false;
        }
        if (matches && profile.maxResolution != null && (videoHeight == null || videoHeight >= profile.maxResolution)) {
            matches = false;
        }

        // Size filter (MB) — originalSizeBytes is always present (from fs.stat)
        if (matches && profile.minSize != null && videoSizeMb < profile.minSize) {
            matches = false;
        }
        if (matches && profile.maxSize != null && videoSizeMb >= profile.maxSize) {
            matches = false;
        }

        // Bitrate bracket filter — FAIL-CLOSED
        if (matches && profile.brBracket) {
            const bracket = parseBitrateBracket(profile.brBracket);
            if (bracket.min != null && (videoBitrateKbps == null || videoBitrateKbps < bracket.min)) {
                matches = false;
            }
            if (matches && bracket.max != null && (videoBitrateKbps == null || videoBitrateKbps >= bracket.max)) {
                matches = false;
            }
        }

        // Tag filter — deriveVideoTags returns [] when codec+height are null,
        // so matchesTagFilter naturally returns false for non-empty filters (fail-closed)
        if (matches && profile.tagFilter) {
            matches = matchesTagFilter(videoTags, profile.tagFilter);
        }

        // Force encode matches everything (overrides all criteria above)
        if (profile.forceEncode) {
            matches = true;
        }

        if (matches) {
            return { matched: true, profileId: profile.id };
        }
    }

    // No profile matched
    return { matched: false, profileId: null };
}