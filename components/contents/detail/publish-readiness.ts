import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import {
    ContentFormat,
    isFormatPlatformCompatible,
} from "@/shared-libs/firestore/trendly-pro/constants/content-format";
import { Platform, PlatformEnum } from "@/shared-libs/firestore/trendly-pro/constants/platform";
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
export function contentPublishGates({
    contentFormat,
    attachments,
    caption,
    hashtags,
    designRenderState,
}: PublishReadinessInput): PublishGate[] {
    const gates: PublishGate[] = [];
    const atts = attachments ?? [];

    // A film is a player page until it is rendered. Check this BEFORE the
    // media rules so the user gets the actionable message ("Render your film")
    // instead of the generic one ("Add an image"), which would send them
    // looking for an upload button they don't need.
    if (designRenderState === "never") {
        gates.push({
            section: "media",
            message: "Render your film before publishing.",
        });
        return gates;
    }
    if (designRenderState === "stale") {
        gates.push({
            section: "media",
            message: "Re-render your film — it changed since the last render.",
        });
        return gates;
    }

    switch (contentFormat) {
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
    }

    // Every non-text format still needs *something* to say. The backend will
    // happily post a bare image, but an empty caption is almost always an
    // oversight rather than an intent, and it's unrecoverable once live.
    if (contentFormat !== "text" && !caption.trim() && !hashtags.trim()) {
        gates.push({ section: "caption", message: "Add a caption before publishing." });
    }

    return gates;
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
    const { contentFormat, attachments, caption, title, hashtags } = input;
    const atts = attachments ?? [];
    const out: DestinationBlock[] = [];

    for (const d of destinations) {
        const block = (reason: string) =>
            out.push({ socialAccountId: d.socialAccountId, platform: d.platform, reason });

        // The format↔platform matrix is the first gate — e.g. Instagram has no
        // text-post format ("instagram does not support text-only posts").
        if (!isFormatPlatformCompatible(contentFormat, d.platform)) {
            block(`${platformLabel(d.platform)} can't post a ${contentFormat}`);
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
                const ytTitle = (platformOptions.youtubeTitle ?? "").trim() || title.trim();
                if (!ytTitle) block("Needs a video title");
                break;
            }
            case PlatformEnum.Reddit: {
                // publishToReddit: subreddit + title are both required.
                if (!(platformOptions.redditSubreddit ?? "").trim()) {
                    block("Needs a subreddit");
                    break;
                }
                if (!(platformOptions.redditTitle ?? "").trim()) block("Needs a post title");
                break;
            }
            case PlatformEnum.Twitter: {
                // publishToTwitter: "twitter: post has no text". A caption over
                // 280 is NOT a block — tweetSegments() auto-splits it into a
                // thread, same as utils/twitter-thread.ts does here.
                const thread = platformOptions.twitterThread ?? [];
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
    const { contentFormat, attachments } = input;
    if (contentFormat !== "carousel") return [];

    const children = carouselChildren(attachments ?? []);
    const videos = videoSlides(children);
    const images = imageSlides(children);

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

        // ⚠️ FACEBOOK HAS NO CAROUSEL BRANCH AT ALL on the backend —
        // publishToFacebook tests firstVideoURL before firstImageURL, so a
        // carousel holding any motion slide goes out as a SINGLE VIDEO POST
        // of that one slide, with every photograph gone, and nothing logged.
        //
        // That is not new, but this change made it reachable: until a
        // carousel could hold video, the same post went out as the first
        // photograph. Building Facebook a carousel path is out of scope here
        // (the settled decision is to leave Facebook carousels alone), so the
        // honest move is to say so before the press rather than after.
        if (d.platform === PlatformEnum.Facebook && videos.length > 0) {
            warn(
                d.platform,
                `${label} does not post carousels — it will publish ${slideList(videos.slice(0, 1))} ` +
                    `on its own, and the other ${children.length - 1} ` +
                    `${children.length - 1 === 1 ? "slide" : "slides"} will not be posted.`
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
