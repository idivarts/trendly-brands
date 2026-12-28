import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import {
    ContentFormat,
    isFormatPlatformCompatible,
} from "@/shared-libs/firestore/trendly-pro/constants/content-format";
import { Platform, PlatformEnum } from "@/shared-libs/firestore/trendly-pro/constants/platform";
import type { DesignCutRenderStatus } from "@/shared-libs/firestore/trendly-pro/models/design-v3";
import {
    effectiveContentForPlatform,
    type IContentVariation,
} from "@/shared-libs/firestore/trendly-pro/models/variations";
import { SOCIAL_PLATFORM_MAP } from "@/constants/Socials";
import { PlatformOptions, SocialDestination } from "@/components/contents/types";

// ─── publish-readiness ────────────────────────────────────────────────────────
// Can this content actually be published, and if not, what's missing?
//
// ⚠️ These checks MIRROR the backend's publish-time validation in
// `backend-sls/internal/trendlyapis/publishing/publish.go` (publishToInstagram,
// publishToYouTube, publishToReddit, publishToTwitter, …). The backend remains
// the real enforcement — it's the only side that sees the final content. This
// module exists because those backend errors surface *asynchronously*: the
// publish is queued, the worker fails minutes later, and the user learns about
// it from a `partially_failed` status long after they could have fixed it.
//
// Keep the two in sync. If you add a requirement to a publishTo* function,
// add the matching rule here (and vice versa).
//
// Two tiers, because they're knowable at different moments:
//
//   • CONTENT tier — depends only on the content + its format. Knowable before
//     the publish modal opens, so it GATES the modal: the user is sent back to
//     the field that needs filling.
//
//   • DESTINATION tier — depends on which accounts were picked, so it's only
//     knowable inside the modal. It does NOT gate publishing; it disables the
//     one offending destination chip so a user publishing to three platforms
//     isn't blocked by the third.

/** Which editor section a content-tier gap belongs to — drives scroll + highlight. */
export type PublishGateSection = "media" | "caption" | "title";

/** A content-level gap that must be filled before the publish modal can open. */
export interface PublishGate {
    section: PublishGateSection;
    /** Shown in the toast. Imperative, names the fix — not the failure. */
    message: string;
}

/** A per-destination gap. The chip is disabled and shows `reason` inline. */
export interface DestinationBlock {
    socialAccountId: string;
    platform: Platform;
    /** Terse, fits under a chip. e.g. "Needs a subreddit". */
    reason: string;
}

const hasImage = (atts: Attachment[]) => atts.some((a) => !!a.imageUrl);
const hasVideo = (atts: Attachment[]) => atts.some((a) => !!a.playUrl || !!a.appleUrl);

const platformLabel = (p: Platform) => SOCIAL_PLATFORM_MAP[p]?.label ?? p;

// ─── Carousels ────────────────────────────────────────────────────────────────
// Mirrors `backend-sls/internal/trendlyapis/publishing/carousel.go` —
// carouselChildren, instagramCarousel, linkedInImageSubset. Those three are the
// enforcement; these are the same rules said early enough to act on.

/** A carousel needs two slides to be a carousel at all. */
export const MIN_CAROUSEL_CHILDREN = 2;
/** Instagram's child cap, and the binding one — every other surface takes more. */
export const MAX_INSTAGRAM_CAROUSEL = 10;
/** LinkedIn's multi-image cap. */
export const MAX_LINKEDIN_MULTI_IMAGE = 20;

interface CarouselChild {
    isVideo: boolean;
    /** 1-based slide number, as a person counts them on the strip. */
    slide: number;
}

/**
 * Every attachment that can be a carousel slide, in the order the content
 * holds them.
 *
 * ⚠️ SELECTED ON THE URL, NOT ON `type`, because that is what the backend does:
 * carouselChildren takes `imageUrl` first, then `playUrl`, then `appleUrl`, and
 * skips an attachment that has none. The three local `isVideoAttachment`
 * helpers elsewhere in this folder key on `type === "video" || "reel"`, which
 * is right for drawing a tile and wrong here — an attachment typed "video" with
 * no URL yet would count as a slide on this side and be skipped on the other,
 * so the modal would say two slides and the publish would refuse with "needs at
 * least 2". The precedence matters too: an attachment carrying both an image
 * and a play URL publishes as the IMAGE child, so it is not a video slide.
 */
const carouselChildren = (atts: Attachment[]): CarouselChild[] => {
    const out: CarouselChild[] = [];
    atts.forEach((a) => {
        if (a.imageUrl) out.push({ isVideo: false, slide: out.length + 1 });
        else if (a.playUrl || a.appleUrl) out.push({ isVideo: true, slide: out.length + 1 });
    });
    return out;
};

const videoSlides = (children: CarouselChild[]) => children.filter((c) => c.isVideo);
const imageSlides = (children: CarouselChild[]) => children.filter((c) => !c.isVideo);

/** "slide 3" / "slides 2 and 5" / "slides 1, 4 and 6" — how a person says it. */
const slideList = (children: CarouselChild[]): string => {
    const n = children.map((c) => c.slide);
    const word = n.length === 1 ? "slide" : "slides";
    if (n.length <= 1) return `${word} ${n.join("")}`;
    return `${word} ${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
};

const isLinkedIn = (p: Platform) =>
    p === PlatformEnum.LinkedIn || p === PlatformEnum.LinkedInPage;

/** The part of a variation the readiness rules read. */
export type ReadinessVariation = Pick<
    IContentVariation,
    "platform" | "caption" | "hashtags" | "attachments" | "overriddenFields" | "platformOptions"
>;

export interface PublishReadinessInput {
    contentFormat: ContentFormat;
    attachments: Attachment[];
    caption: string;
    title: string;
    hashtags: string;
    /**
     * When the design lane owns this content: whether the film on screen has
     * been exported into publishable media. "stale" is the case worth gating —
     * attachments DO exist (so the media checks below pass) but they came from
     * an earlier cut, so publishing would ship a video that does not match
     * what the user is looking at. Undefined when no film is involved.
     */
    designRenderState?: "never" | "stale" | "current";
    /**
     * This post's per-platform variations.
     *
     * ⚠️ READINESS STOPPED BEING ONE ANSWER when a design could hold one cut
     * per platform. A cut's films land on THAT platform's variation
     * `attachments`, so Instagram can be ready on its 9:16 film while YouTube
     * is still waiting on its 16:9 — and a gate that reads only the generic
     * post either refuses a publish the backend would make, or waves through
     * one it would refuse. Every per-destination rule below therefore resolves
     * the platform's EFFECTIVE fields first, by the same merge the backend's
     * `EffectiveForPlatform` runs at publish time, for scheduled posts too.
     *
     * Absent is the normal case and means "every destination publishes the
     * generic post", which is exactly what used to be assumed.
     */
    variations?: ReadinessVariation[] | Record<string, ReadinessVariation>;
    /**
     * The platforms this post actually targets (`content.platforms`).
     *
     * ⚠️ NEEDED BECAUSE A VARIATION OUTLIVES THE TARGET. Dropping Instagram
     * from a post does not delete its variation document, so without this the
     * content-tier media and caption gates were stood down by a leftover
     * Instagram variation on a YouTube-only post whose master film had never
     * been rendered — the destination was still blocked, so nothing wrong
     * published, but the earlier and far more actionable "Render your film"
     * was lost.
     *
     * Absent, or empty, means "we were not told", and every aggregate below
     * then reads every variation exactly as it did before.
     *
     * Deliberately NOT applied to {@link effectiveForDestination}: a
     * destination is a chosen account, and the backend's EffectiveForPlatform
     * merges its variation whatever `platforms` says. Only the "does ANY
     * platform have its own?" questions are scoped.
     */
    targetPlatforms?: Platform[];
    /**
     * Each destination platform's CUT state, as `GET …/designs/:id/cuts`
     * derives it — keyed by platform.
     *
     * ⚠️ `designRenderState` above is the MASTER's and says nothing about a
     * cut. A cut's staleness is "rendered from a revision the design has since
     * moved off", which only the backend can answer (it compares the cut's
     * renderedPrefix against the design's current projectPrefix), and the
     * studio's own chip row already asks it. Absent means no cut state is
     * known, and every destination is judged exactly as it was before.
     */
    cutStates?: Partial<Record<Platform, DesignCutRenderStatus>>;
}

const variationList = (
    v: PublishReadinessInput["variations"]
): ReadinessVariation[] => (Array.isArray(v) ? v : Object.values(v ?? {}));

/** This platform's variation, or undefined when it has none. */
export function variationForPlatform(
    input: Pick<PublishReadinessInput, "variations">,
    platform: Platform
): ReadinessVariation | undefined {
    return variationList(input.variations).find((v) => v?.platform === platform);
}

/** What a field a destination publishes was resolved from. */
export type FieldOrigin = "own" | "generic";

/** Exactly what one destination will publish, after the merge. */
export interface EffectiveForDestination {
    attachments: Attachment[];
    caption: string;
    hashtags: string;
    platformOptions: PlatformOptions;
    mediaOrigin: FieldOrigin;
    captionOrigin: FieldOrigin;
}

/**
 * The content one platform actually gets.
 *
 * ⚠️ `platformOptions` is REPLACED wholesale by the variation's when it has
 * any, never merged key by key — because that is what the backend does. A
 * variation carrying a Reddit subreddit and no YouTube title does not inherit
 * the generic YouTube title, and a gate that merged them would pass a
 * destination the publisher then refuses.
 */
export function effectiveForDestination(
    platform: Platform,
    input: PublishReadinessInput,
    genericOptions: PlatformOptions
): EffectiveForDestination {
    const variation = variationForPlatform(input, platform);
    const merged = effectiveContentForPlatform(
        {
            caption: input.caption ?? "",
            hashtags: input.hashtags ?? "",
            attachments: input.attachments ?? [],
            platformOptions: genericOptions,
        },
        variation
    );
    const overridden = new Set(variation?.overriddenFields ?? []);
    return {
        attachments: merged.attachments ?? [],
        caption: merged.caption ?? "",
        hashtags: merged.hashtags ?? "",
        platformOptions: merged.platformOptions ?? {},
        mediaOrigin: overridden.has("attachments") ? "own" : "generic",
        captionOrigin: overridden.has("caption") ? "own" : "generic",
    };
}

/**
 * The variations that belong to a platform this post still targets.
 *
 * ⚠️ Only for the "does ANY platform have its own …?" aggregates, which stand
 * the CONTENT-tier gates down. Those gates are about the generic post, and the
 * only thing that makes them safe to stand down is a destination that is
 * getting something else instead — which a variation for a platform the post
 * no longer targets is not. See {@link PublishReadinessInput.targetPlatforms}.
 */
const targetedVariations = (input: PublishReadinessInput): ReadinessVariation[] => {
    const all = variationList(input.variations);
    const targets = input.targetPlatforms;
    if (!targets || targets.length === 0) return all;
    return all.filter((v) => !!v?.platform && targets.includes(v.platform));
};

/** Whether any targeted platform carries media of its own — a cut's film, in practice. */
export function anyPlatformHasOwnMedia(input: PublishReadinessInput): boolean {
    return targetedVariations(input).some((v) =>
        (v?.overriddenFields ?? []).includes("attachments")
    );
}

/**
 * Content-tier gaps, in the order the user should fix them (which is also the
 * order the sections appear on the page, so the scroll-to always moves down).
 *
 * Mirrors the format→media requirements the backend enforces per platform. We
 * check them against the content's FORMAT rather than per-destination because
 * the format is what the user chose up front, and every platform that supports
 * a given format needs the same media for it.
 */
export function contentPublishGates(input: PublishReadinessInput): PublishGate[] {
    const { contentFormat, attachments, caption, hashtags, designRenderState } = input;
    const gates: PublishGate[] = [];
    const atts = attachments ?? [];

    // ── Why the design gates can be stood down ───────────────────────────
    // They are about the GENERIC post's film, and with per-platform cuts a
    // destination can have a film of its own that the generic post does not.
    // Refusing to open the modal then refuses a publish the backend would
    // happily make — Instagram's 9:16 cut is rendered and attached to its
    // variation, and the master simply is not. So once any platform carries
    // media of its own the question moves to the per-destination tier, where
    // the ones that are NOT ready are named individually and the ready ones
    // can still go out. With nothing overridden this is exactly the rule it
    // has always been.
    const perPlatformMedia = anyPlatformHasOwnMedia(input);

    // A film is a player page until it is rendered. Check this BEFORE the
    // media rules so the user gets the actionable message ("Render your film")
    // instead of the generic one ("Add an image"), which would send them
    // looking for an upload button they don't need.
    if (designRenderState === "never" && !perPlatformMedia) {
        gates.push({
            section: "media",
            message: "Render your film before publishing.",
        });
        return gates;
    }
    if (designRenderState === "stale" && !perPlatformMedia) {
        gates.push({
            section: "media",
            message: "Re-render your film — it changed since the last render.",
        });
        return gates;
    }

    // ⚠️ The media rules below all read the GENERIC post's files. Once a
    // platform has its own, "this post has no video" has stopped being a fact
    // about the post — it is a fact about one destination, and saying it here
    // would close the modal on a user whose Instagram cut is rendered and
    // attached. The same gap is caught per destination instead (see
    // destinationBlocks), where the ready platforms can still go out.
    switch (perPlatformMedia ? "__per_platform__" : contentFormat) {
        case "post":
            // publishToInstagram default branch: "post has no image attachment".
            if (!hasImage(atts)) {
                gates.push({ section: "media", message: "Add an image before publishing." });
            }
            break;
        case "story":
            // publishToInstagram "story": "story has no image attachment".
            if (!hasImage(atts)) {
                gates.push({ section: "media", message: "A story needs an image." });
            }
            break;
        case "carousel": {
            // ⚠️ SLIDES OF EITHER KIND, not images. The publisher builds a
            // carousel child from an image OR a video (carousel.go →
            // carouselChildren / instagramCarousel), so counting only images
            // here would refuse a perfectly publishable mixed carousel — and
            // tell the user to "add one more image" about a post that already
            // has the slides it needs. This rule was the last thing still
            // asserting the images-only constraint the backend dropped.
            //
            // The CAP is deliberately not gated: Instagram truncates to ten
            // rather than refusing, so blocking here would stop a publish the
            // backend would happily make. It is a per-destination warning
            // instead — see destinationWarnings.
            const n = carouselChildren(atts).length;
            if (n < MIN_CAROUSEL_CHILDREN) {
                gates.push({
                    section: "media",
                    message:
                        n === 0
                            ? `A carousel needs at least ${MIN_CAROUSEL_CHILDREN} slides.`
                            : `A carousel needs at least ${MIN_CAROUSEL_CHILDREN} slides — add one more.`,
                });
            }
            break;
        }
        case "reel":
        case "video":
            // publishToInstagram "reel"/"video" + publishToYouTube both require one.
            if (!hasVideo(atts)) {
                gates.push({
                    section: "media",
                    message: `A ${contentFormat} needs a video.`,
                });
            }
            break;
        case "text":
            // A text post is nothing but its text — buildCaption() would be empty.
            if (!caption.trim() && !hashtags.trim()) {
                gates.push({ section: "caption", message: "Write your post before publishing." });
            }
            break;
        case "live":
            // Not publishable through the API — scheduled as a reminder only.
            break;
        default:
            // Per-platform media, handled per destination. A text post never
            // reaches here: it has no media for a platform to override.
            break;
    }

    // Every non-text format still needs *something* to say. The backend will
    // happily post a bare image, but an empty caption is almost always an
    // oversight rather than an intent, and it's unrecoverable once live.
    //
    // Stood down for the same reason as the media rules when a platform has
    // written its own caption: an empty generic caption is then not what any
    // of those destinations is going to post. The destinations still relying
    // on it are named one by one below.
    if (
        contentFormat !== "text" &&
        !caption.trim() &&
        !hashtags.trim() &&
        !anyPlatformHasOwnCaption(input)
    ) {
        gates.push({ section: "caption", message: "Add a caption before publishing." });
    }

    return gates;
}

/**
 * Whether any targeted platform has written a caption of its own with words in
 * it.
 *
 * Scoped to the targeted platforms for the same reason the media question is: a
 * caption on a variation for a platform the post no longer goes to is not what
 * any of these destinations will post, so it is no reason to stop saying the
 * generic caption is empty.
 */
export function anyPlatformHasOwnCaption(input: PublishReadinessInput): boolean {
    return targetedVariations(input).some(
        (v) =>
            (v?.overriddenFields ?? []).includes("caption") &&
            !!(v?.caption ?? "").trim()
    );
}

/**
 * The media this format needs, asked of one set of files.
 *
 * ⚠️ The SAME rules the content tier applies, said about one destination's
 * own attachments. Deliberately one function rather than two copies: the day
 * they disagree, a post is either refused on a destination the publisher would
 * have accepted or waved through on one it refuses, and nothing on screen says
 * which rule won. Returns null when the files are enough, or the sentence
 * naming what is missing.
 */
export function missingMediaFor(
    contentFormat: ContentFormat,
    atts: Attachment[]
): string | null {
    switch (contentFormat) {
        case "post":
            return hasImage(atts) ? null : "Needs an image";
        case "story":
            return hasImage(atts) ? null : "Needs an image";
        case "carousel": {
            const n = carouselChildren(atts).length;
            return n >= MIN_CAROUSEL_CHILDREN
                ? null
                : `Needs ${MIN_CAROUSEL_CHILDREN} slides`;
        }
        case "reel":
        case "video":
            return hasVideo(atts) ? null : "Needs a video";
        case "text":
        case "live":
        default:
            // A text post is its text, and a live is a reminder rather than a
            // publish. Neither has media to be missing.
            return null;
    }
}

/**
 * Destination-tier blocks for the currently-picked accounts. Each entry means
 * "this one account can't go out yet" — not "publishing is impossible".
 */
export function destinationBlocks(
    destinations: SocialDestination[],
    platformOptions: PlatformOptions,
    input: PublishReadinessInput
): DestinationBlock[] {
    const { contentFormat, title } = input;
    const out: DestinationBlock[] = [];

    for (const d of destinations) {
        // ⚠️ THIS DESTINATION'S OWN CONTENT, not the post's. With per-platform
        // cuts the files differ by platform, so a rule run against the generic
        // attachments answers about a film this destination is not getting.
        // Identical to the generic post wherever nothing is overridden, which
        // is every post that predates cuts.
        const own = effectiveForDestination(d.platform, input, platformOptions);
        const atts = own.attachments;
        const caption = own.caption;
        const hashtags = own.hashtags;
        const options = own.platformOptions;

        const block = (reason: string) =>
            out.push({ socialAccountId: d.socialAccountId, platform: d.platform, reason });

        // The format↔platform matrix is the first gate — e.g. Instagram has no
        // text-post format ("instagram does not support text-only posts").
        if (!isFormatPlatformCompatible(contentFormat, d.platform)) {
            block(`${platformLabel(d.platform)} can't post a ${contentFormat}`);
            continue;
        }

        // ⚠️ A destination still on the GENERIC film inherits the generic
        // film's problem. Once any platform has its own media the content-tier
        // design gate stands down — so without this, a master that never
        // rendered (or rendered and was then edited) would be published
        // silently by every platform that did not take a cut of its own. The
        // gate did not disappear; it moved here, to the destinations it is
        // still true about.
        if (own.mediaOrigin === "generic") {
            if (contentFormat !== "text" && input.designRenderState === "never") {
                block("Film not rendered");
                continue;
            }
            if (contentFormat !== "text" && input.designRenderState === "stale") {
                block("Film changed since the render");
                continue;
            }
        }

        // ⚠️ AND A DESTINATION WITH ITS OWN CUT HAS ITS OWN STALENESS. Nothing
        // above asks about it: `designRenderState` is derived from the master,
        // and the content-tier design gate stands down for the whole post the
        // moment any platform overrides `attachments`. So three rendered cuts,
        // one edit to the film, and all three destinations read ready and
        // publish films from a revision the design has moved off — while a
        // fourth destination still on the master is blocked for exactly that.
        // The studio has known this all along (it is the `state` every chip
        // draws); this is the content page finally asking.
        //
        // Only "stale" blocks. A cut mid-render, or one whose render failed,
        // still has whatever file it had, and refusing those would refuse a
        // publish the backend would happily make — the failure this whole
        // module exists to avoid.
        if (contentFormat !== "text" && own.mediaOrigin === "own") {
            if (input.cutStates?.[d.platform] === "stale") {
                block("Film changed since the render");
                continue;
            }
        }

        // ── What this one destination is still waiting on ────────────────
        // The format's media requirement, asked of THIS destination's files.
        // It used to be a content-tier gate only, which was right while every
        // platform published the same thing: now a post can be ready on
        // Instagram's 9:16 cut and waiting on YouTube's 16:9, and this is
        // where the second half of that sentence is said.
        const missing = missingMediaFor(contentFormat, atts);
        if (missing) {
            block(missing);
            continue;
        }
        // Nothing to say at all. Caught per destination for the same reason:
        // an empty generic caption is not what a platform that wrote its own
        // is going to post.
        //
        // ⚠️ Twitter is excluded because its own rule below is NOT the same
        // one: a thread with no shared caption is perfectly publishable there,
        // and blocking it here would refuse a post the publisher would make.
        if (
            contentFormat !== "text" &&
            d.platform !== PlatformEnum.Twitter &&
            !caption.trim() &&
            !hashtags.trim()
        ) {
            block("Needs a caption");
            continue;
        }

        // LinkedIn has no mixed carousel: an organic multi-image post takes
        // images only, and video there is a different post type. The publisher
        // therefore sends LinkedIn the IMAGE SUBSET (carousel.go →
        // linkedInImageSubset) and REFUSES when fewer than two photographs are
        // left — at which point there is no multi-image post to make, and
        // publishing the one photograph alone would silently turn a carousel
        // into something else. That refusal is a block, not a warning.
        if (contentFormat === "carousel" && isLinkedIn(d.platform)) {
            const images = imageSlides(carouselChildren(atts));
            if (images.length < MIN_CAROUSEL_CHILDREN) {
                block(`Needs ${MIN_CAROUSEL_CHILDREN} photo slides`);
                continue;
            }
        }

        switch (d.platform) {
            case PlatformEnum.YouTube: {
                // publishToYouTube: "youtube requires a video attachment".
                if (!hasVideo(atts)) {
                    block("Needs a video");
                    break;
                }
                // Title falls back to ct.Title, then to "Untitled" — which is a
                // bad public title, so require a real one here.
                const ytTitle = (options.youtubeTitle ?? "").trim() || title.trim();
                if (!ytTitle) block("Needs a video title");
                break;
            }
            case PlatformEnum.Reddit: {
                // publishToReddit: subreddit + title are both required.
                if (!(options.redditSubreddit ?? "").trim()) {
                    block("Needs a subreddit");
                    break;
                }
                if (!(options.redditTitle ?? "").trim()) block("Needs a post title");
                break;
            }
            case PlatformEnum.Twitter: {
                // publishToTwitter: "twitter: post has no text". A caption over
                // 280 is NOT a block — tweetSegments() auto-splits it into a
                // thread, same as utils/twitter-thread.ts does here.
                const thread = options.twitterThread ?? [];
                const hasThread = thread.some((t) => t.trim());
                if (!hasThread && !caption.trim() && !hashtags.trim()) block("Needs text");
                break;
            }
            default:
                break;
        }
    }

    return out;
}

/**
 * A per-destination note that does NOT stop the publish: the post will go out,
 * and it will not be quite what the strip shows.
 *
 * ── Why this is its own tier ────────────────────────────────────────────────
 * A block and a warning are different promises. A block means "this will fail";
 * a warning means "this will succeed, differently" — LinkedIn posting four of
 * six slides, Instagram posting the first ten of twelve. The publisher makes
 * both of those choices deliberately and reports them in its own result, which
 * the user reads minutes later, after the post is live and the decision is no
 * longer theirs to make. Said here, it is still theirs.
 *
 * Never a block, because the backend does not refuse either case — gating them
 * would stop a publish the backend would happily make.
 */
export interface DestinationWarning {
    platform: Platform;
    /** One sentence. Names the platform and what it will actually do. */
    message: string;
}

/**
 * What the selected destinations will do differently, before the press.
 *
 * Carousels only — they are the one format where a platform silently publishes
 * something other than what is on the strip. Deduplicated by message, so two
 * LinkedIn accounts produce one note rather than two identical ones.
 */
export function destinationWarnings(
    destinations: SocialDestination[],
    input: PublishReadinessInput
): DestinationWarning[] {
    const { contentFormat } = input;
    if (contentFormat !== "carousel") return [];

    const out: DestinationWarning[] = [];
    const seen = new Set<string>();
    const warn = (platform: Platform, message: string) => {
        if (seen.has(message)) return;
        seen.add(message);
        out.push({ platform, message });
    };

    for (const d of destinations) {
        if (!isFormatPlatformCompatible(contentFormat, d.platform)) continue;
        const label = platformLabel(d.platform);
        // ⚠️ This destination's OWN slides. A platform publishing its own cut
        // has its own slide count, so "slides 2 and 4 will be left out" has to
        // be counted on the files that platform is getting — counted on the
        // generic post's it would name the wrong slides.
        //
        // Inside the loop rather than above it, because the answer now differs
        // per destination. Identical for every platform that inherits.
        const children = carouselChildren(
            effectiveForDestination(d.platform, input, {}).attachments
        );
        const videos = videoSlides(children);
        const images = imageSlides(children);

        // LinkedIn drops the motion slides. Only worth saying when enough
        // photographs remain to still be a carousel — below that it is a block
        // (see destinationBlocks), and a warning beside a block reads as if the
        // post were going out.
        if (isLinkedIn(d.platform) && videos.length > 0 && images.length >= MIN_CAROUSEL_CHILDREN) {
            warn(
                d.platform,
                `${label} does not take video inside a carousel, so ${slideList(videos)} ` +
                    // ⚠️ CLAMPED. The unclamped count contradicted the very next
                    // warning: 22 photographs + 1 video read "it gets the 22
                    // photographs" directly above "LinkedIn takes 20 images".
                    `will be left out — it gets ${Math.min(images.length, MAX_LINKEDIN_MULTI_IMAGE)} photographs.`
            );
        }
        if (images.length > MAX_LINKEDIN_MULTI_IMAGE && isLinkedIn(d.platform)) {
            warn(
                d.platform,
                `${label} takes ${MAX_LINKEDIN_MULTI_IMAGE} images — the rest will not be posted.`
            );
        }

        // ⚠️ FACEBOOK HAS NO CAROUSEL BRANCH AT ALL on the backend.
        // publishToFacebook reads firstVideoURL, then firstImageURL, and posts
        // THAT ONE ITEM — a page video when any slide has motion, otherwise a
        // single photograph. Either way every other slide is gone, and nothing
        // is logged.
        //
        // ⚠️ NOT GUARDED ON `videos.length > 0`, which is what it used to be.
        // Facebook supports the carousel FORMAT, so a six-photograph carousel
        // to a Page showed green, reported `published`, and put one photograph
        // on the Page — the commonest carousel shape there was the one shape
        // this file said nothing about, while the LinkedIn and Instagram
        // warnings beside it covered rarer ones.
        //
        // Building Facebook a carousel path is out of scope (the settled
        // decision is to leave Facebook carousels alone), so the honest move is
        // to say so before the press rather than after. Below two slides it is
        // a content-tier gate's problem, not a warning's.
        if (d.platform === PlatformEnum.Facebook && children.length >= MIN_CAROUSEL_CHILDREN) {
            // The one item that actually goes out, in the publisher's own
            // order of preference: the first motion slide if there is one,
            // else the first slide.
            const only = videos.length > 0 ? videos[0] : children[0];
            const rest = children.length - 1;
            warn(
                d.platform,
                `${label} does not post carousels — it will publish ${slideList([only])} ` +
                    `on its own, and the other ${rest} ` +
                    `${rest === 1 ? "slide" : "slides"} will not be posted.`
            );
        }

        // Instagram truncates at ten in silence. The backend keeps the first
        // ten and reports the drop; this is that report, early.
        if (d.platform === PlatformEnum.Instagram && children.length > MAX_INSTAGRAM_CAROUSEL) {
            const dropped = children.length - MAX_INSTAGRAM_CAROUSEL;
            warn(
                d.platform,
                `${label} takes ${MAX_INSTAGRAM_CAROUSEL} slides — the last ${dropped} ` +
                    `${dropped === 1 ? "slide" : "slides"} will not be posted.`
            );
        }
    }
    return out;
}

/** Fast lookup for the modal: socialAccountId → reason it can't publish. */
export function destinationBlockMap(
    destinations: SocialDestination[],
    platformOptions: PlatformOptions,
    input: PublishReadinessInput
): Map<string, string> {
    const m = new Map<string, string>();
    for (const b of destinationBlocks(destinations, platformOptions, input)) {
        m.set(b.socialAccountId, b.reason);
    }
    return m;
}

// ─── Readiness, per destination ───────────────────────────────────────────────
// ⚠️ PUBLISH READINESS STOPPED BEING ONE ANSWER.
//
// It used to read one render state and refuse the whole post. With per-platform
// cuts that is wrong in both directions: Instagram is ready because its 9:16
// film is rendered and attached to its variation, while YouTube still waits on
// its 16:9 — and the post can go out to the ones that are ready.
//
// This is where a half-finished set of cuts either helps you or traps you, so
// the modal says, per destination, which film it is sending and whose caption
// it is using, and names what the rest are waiting on.

/** What one destination will send, and whether it can. */
export interface DestinationReadiness {
    socialAccountId: string;
    platform: Platform;
    label: string;
    ready: boolean;
    /** Why not. Terse, fits under a chip. */
    reason?: string;
    /** Whether the film it sends is its own cut's or the generic post's. */
    mediaOrigin: FieldOrigin;
    /** Whether the caption it sends is its own or the generic post's. */
    captionOrigin: FieldOrigin;
    /** Whether it has any media at all to send. */
    hasMedia: boolean;
}

export function destinationReadiness(
    destinations: SocialDestination[],
    platformOptions: PlatformOptions,
    input: PublishReadinessInput
): DestinationReadiness[] {
    const blocked = destinationBlockMap(destinations, platformOptions, input);
    return destinations.map((d) => {
        const own = effectiveForDestination(d.platform, input, platformOptions);
        const reason = blocked.get(d.socialAccountId);
        return {
            socialAccountId: d.socialAccountId,
            platform: d.platform,
            label: platformLabel(d.platform),
            ready: !reason,
            reason,
            mediaOrigin: own.mediaOrigin,
            captionOrigin: own.captionOrigin,
            hasMedia: own.attachments.some((a) => !!(a.imageUrl || a.playUrl || a.appleUrl)),
            };
    });
}

/**
 * The destinations that can go out now.
 *
 * ── Why the subset is worked out HERE ─────────────────────────────────────
 * Because only this side knows what is missing before anything is attempted.
 * The backend's own idea of a subset is derived from results that already
 * exist — RetryPublish reads the destinations that FAILED — and a blocked
 * destination has not failed yet; left in a publish it would be attempted and
 * fail, landing the whole post in `partially_failed`.
 *
 * ⚠️ IT IS NOT APPLIED TO THE POST. `/publish` takes the ids as
 * `{onlyDestinations}` in the request, so this answer rides along with a
 * publish and leaves the post's own `destinations` field — a persisted field —
 * exactly as the user set it. Writing it back there instead took the blocked
 * accounts off the post for good.
 */
export function readyDestinations(
    destinations: SocialDestination[],
    platformOptions: PlatformOptions,
    input: PublishReadinessInput
): SocialDestination[] {
    const blocked = destinationBlockMap(destinations, platformOptions, input);
    return destinations.filter((d) => !blocked.has(d.socialAccountId));
}

/**
 * What the ones that cannot go out are waiting on, as one sentence.
 *
 * Grouped by reason rather than listed per account: two Instagram accounts
 * waiting on the same film is one fact, and a user reading two identical lines
 * has to work out that it is.
 */
export function waitingOnSentence(
    readiness: DestinationReadiness[]
): string {
    const notReady = readiness.filter((r) => !r.ready);
    if (notReady.length === 0) return "";
    const byReason = new Map<string, string[]>();
    for (const r of notReady) {
        const reason = r.reason ?? "Not ready";
        const names = byReason.get(reason) ?? [];
        if (!names.includes(r.label)) names.push(r.label);
        byReason.set(reason, names);
    }
    const parts: string[] = [];
    byReason.forEach((names, reason) => {
        const who =
            names.length === 1
                ? names[0]
                : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
        // The reason is written as a chip ("Needs a video"), so it reads as a
        // sentence with the platform in front of it.
        parts.push(`${who}: ${reason.toLowerCase()}`);
    });
    return parts.join(" · ");
}


/**
 * The backend's reason for a destination deliberately LEFT OUT of a publish,
 * as opposed to one whose platform the content never targeted.
 *
 * ⚠️ Must match `PubSkipHeldBack` in
 * backend-sls/internal/trendlyapis/publishing/publish.go. Two strings on either
 * side of a language boundary: if they drift, a destination the user is waiting
 * on silently disappears from the publish panel, which is exactly what happened
 * while every "skipped" row was dropped as noise.
 *
 * It lives in this module rather than beside the panel because the panel is a
 * React Native component and there is no renderer here to test one against —
 * the repo's standing answer to that is a pure module with its own tests.
 */
export const HELD_BACK_REASON = "held back from an earlier publish, not posted yet";

/** A destination that has not gone out YET, rather than one that never will. */
export const isHeldBack = (r: { status?: string; error?: string }): boolean =>
    r.status === "skipped" && r.error === HELD_BACK_REASON;
