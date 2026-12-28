/**
 * One tile per platform: what each destination is actually going to post.
 *
 * ── Why the post stopped having one piece of media ────────────────────────
 * A design can now hold one cut per platform, each laid out at that platform's
 * own canvas and to its own safe band. When those render, each cut's files land
 * on THAT platform's variation `attachments` — the master stays on the generic
 * post — so "the media of this post" is no longer one answer. Instagram's film
 * is 9:16 and YouTube's is 16:9, and a stage showing one of them is showing one
 * of them.
 *
 * ── Why this reads variations and not the design's cuts ───────────────────
 * The content page never reads the design document; it has `designV3Ref`, which
 * is a pointer and not a cut list. What it DOES subscribe to is the variations
 * — and those are where a cut's film ends up. So the honest source for "what
 * will Instagram get" is the same document the publisher merges at publish time
 * (`EffectiveForPlatform` on the backend, `effectiveContentForPlatform` here),
 * which means the tiles cannot disagree with what goes out.
 *
 * ── Why a tile row appears only sometimes ─────────────────────────────────
 * With nothing overridden, every destination publishes the same files, and a
 * row of identical tiles would invent a distinction that does not exist. A
 * single-platform post must behave exactly as it does today. So the row shows
 * up exactly when at least one platform's media is its own.
 */
import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import { Platform } from "@/shared-libs/firestore/trendly-pro/constants/platform";
import {
    effectiveContentForPlatform,
    type IContentVariation,
} from "@/shared-libs/firestore/trendly-pro/models/variations";
import { SOCIAL_PLATFORM_MAP } from "@/constants/Socials";
import { designMediaToShow, type DesignMediaToShow } from "./design-v3";

/** The part of a variation any of this needs. */
export type MediaVariation = Pick<
    IContentVariation,
    "platform" | "caption" | "hashtags" | "attachments" | "overriddenFields" | "platformOptions"
>;

/** Where a platform's media came from. */
export type MediaOrigin = "own" | "generic";

export interface PlatformMediaTile {
    platform: Platform;
    /** "Instagram", "YouTube" — the label the rest of the app uses. */
    label: string;
    /** The files this destination will publish, after the merge. */
    attachments: Attachment[];
    /** Whether those files are this platform's own, or the generic post's. */
    origin: MediaOrigin;
    /** What to draw, by the same precedence the design stage and the gate use. */
    show: DesignMediaToShow;
    /** Whether the caption that goes out is this platform's own. */
    captionOrigin: MediaOrigin;
}

const label = (p: Platform): string => SOCIAL_PLATFORM_MAP[p]?.label ?? p;

/** Whether a field on this platform's variation overrides the generic one. */
export function overrides(
    variation: MediaVariation | null | undefined,
    field: "caption" | "hashtags" | "attachments"
): boolean {
    return !!variation?.overriddenFields?.includes(field);
}

export interface PlatformMediaInput {
    /** The destinations this post targets, in the order the post lists them. */
    platforms: Platform[];
    /** The generic post's media — what every platform gets unless it overrides. */
    attachments: Attachment[];
    caption: string;
    hashtags: string;
    /** This post's variations, by platform or as a list. */
    variations?: MediaVariation[] | Record<string, MediaVariation>;
    /** True for a carousel: a strip of slides rather than one file. */
    multi?: boolean;
}

const variationList = (
    v: PlatformMediaInput["variations"]
): MediaVariation[] => (Array.isArray(v) ? v : Object.values(v ?? {}));

/** This platform's variation, or undefined when it has none. */
export function variationFor(
    input: Pick<PlatformMediaInput, "variations">,
    platform: Platform
): MediaVariation | undefined {
    return variationList(input.variations).find((v) => v?.platform === platform);
}

/**
 * One tile per destination, in the post's own order.
 *
 * Every platform gets a tile once the row is shown — including the ones still
 * inheriting. A row that listed only the overridden platforms would answer
 * "which platforms have their own film" and leave the more useful question,
 * "what does each platform get", to be worked out by elimination.
 */
export function platformMediaTiles(input: PlatformMediaInput): PlatformMediaTile[] {
    const generic = {
        caption: input.caption ?? "",
        hashtags: input.hashtags ?? "",
        attachments: input.attachments ?? [],
    };
    const seen = new Set<Platform>();
    const out: PlatformMediaTile[] = [];
    for (const platform of input.platforms ?? []) {
        if (!platform || seen.has(platform)) continue;
        seen.add(platform);
        const variation = variationFor(input, platform);
        const effective = effectiveContentForPlatform(generic, variation);
        const own = overrides(variation, "attachments");
        out.push({
            platform,
            label: label(platform),
            attachments: effective.attachments ?? [],
            origin: own ? "own" : "generic",
            // ⚠️ Through designMediaToShow with NO design ref, so the precedence
            // is the one place it already lives: an attachment typed "video"
            // with no URL is not media, and one whose only URL is a playUrl is a
            // video whatever it calls itself. A second copy of that rule here is
            // a second place for the stage and the gate to disagree.
            show: designMediaToShow(null, effective.attachments, !!input.multi),
            captionOrigin: overrides(variation, "caption") ? "own" : "generic",
        });
    }
    return out;
}

/**
 * Whether the per-platform row is worth drawing.
 *
 * True once any targeted platform carries its own media. Below that every
 * destination publishes the same files and the single stage above is the whole
 * truth.
 */
export function platformMediaWorthShowing(input: PlatformMediaInput): boolean {
    if ((input.platforms ?? []).length < 2) return false;
    return (input.platforms ?? []).some((p) => overrides(variationFor(input, p), "attachments"));
}

/** "Instagram has its own film" / "Instagram uses the post's film". */
export function tileOriginLine(tile: PlatformMediaTile): string {
    if (tile.origin === "own") {
        return tile.show.kind === "nothing"
            ? `${tile.label} has its own media and nothing in it yet`
            : `${tile.label} has its own`;
    }
    return tile.show.kind === "nothing" ? "Nothing to post yet" : "From the post";
}

/**
 * The platforms whose media is their own — what a summary line names.
 *
 * Deduplicated and in the post's order, so the sentence reads the way the
 * destinations do.
 */
export function platformsWithOwnMedia(input: PlatformMediaInput): Platform[] {
    return (input.platforms ?? []).filter((p, i, a) => {
        if (a.indexOf(p) !== i) return false;
        return overrides(variationFor(input, p), "attachments");
    });
}
