import { ContentType } from "@/components/content-calendar/types";
import { type DesignKind } from "@/components/designs/design-status";

/**
 * Per-content-type media rules. Drives the Media Stage UI: what can be uploaded
 * or generated, single vs. multi (carousel), the target aspect ratio(s), and
 * whether a script editor is shown.
 *
 * `aspectRatios[0]` is the canonical ratio used for AI generation requests and
 * for the upload validation introduced in Phase 2.
 */
export interface MediaSpec {
    /** "none" → no media area (Live is script-only). */
    kind: "image" | "video" | "none";
    /** Carousel allows multiple ordered assets; everything else is single. */
    multi: boolean;
    /** Human-readable ratio hint shown on the stage (e.g. "9:16", "1:1 or 4:5"). */
    aspectLabel: string;
    /** Accepted ratios; first entry is the canonical one for generation. */
    aspectRatios: string[];
    /**
     * Allowed width/height ratio range for uploads. Out-of-range assets are
     * blocked (Phase 2). A small tolerance is baked in so near-perfect crops
     * aren't falsely rejected. Undefined ⇒ no aspect constraint.
     */
    aspectRange?: { min: number; max: number };
    /** Whether a (script) editor is shown for this type. */
    hasScript: boolean;
}

// Portrait 9:16 ≈ 0.5625; allow 0.50–0.65.
const PORTRAIT_9_16 = { min: 0.5, max: 0.65 };
// 4:5 (0.8) → 1:1 (1.0); allow 0.78–1.02.
const SQUARE_TO_45 = { min: 0.78, max: 1.02 };
// General landscape video. Rather than locking to a sharp 16:9, accept any of
// the standard landscape formats platforms like YouTube support: from 4:3
// (1.333) through 16:9 (1.777) up to ultrawide/cinematic 21:9 (≈2.39). A small
// tolerance is baked into the bounds so near-perfect crops aren't rejected.
const LANDSCAPE_VIDEO = { min: 1.3, max: 2.4 };

export const MEDIA_SPEC: Record<ContentType, MediaSpec> = {
    reel: {
        kind: "video",
        multi: false,
        aspectLabel: "9:16",
        aspectRatios: ["9:16"],
        aspectRange: PORTRAIT_9_16,
        hasScript: true,
    },
    video: {
        // Landscape / long-form video (YouTube, Facebook, LinkedIn, X, IG feed).
        // Accepts any standard landscape format (4:3 → 16:9 → 21:9), not just a
        // sharp 16:9. 16:9 stays the canonical/recommended ratio.
        kind: "video",
        multi: false,
        aspectLabel: "landscape (16:9 recommended)",
        aspectRatios: ["16:9"],
        aspectRange: LANDSCAPE_VIDEO,
        hasScript: true,
    },
    post: {
        kind: "image",
        multi: false,
        aspectLabel: "1:1 or 4:5",
        aspectRatios: ["1:1", "4:5"],
        aspectRange: SQUARE_TO_45,
        hasScript: false,
    },
    carousel: {
        kind: "image",
        multi: true,
        aspectLabel: "1:1 or 4:5",
        aspectRatios: ["1:1", "4:5"],
        aspectRange: SQUARE_TO_45,
        hasScript: false,
    },
    story: {
        kind: "image",
        multi: false,
        aspectLabel: "9:16",
        aspectRatios: ["9:16"],
        aspectRange: PORTRAIT_9_16,
        hasScript: false,
    },
    live: {
        kind: "none",
        multi: false,
        aspectLabel: "",
        aspectRatios: [],
        hasScript: true,
    },
    text: {
        // Plain-text post (Facebook / LinkedIn / X) — the caption IS the content,
        // so there's no media area and no separate script.
        kind: "none",
        multi: false,
        aspectLabel: "",
        aspectRatios: [],
        hasScript: false,
    },
};

/** Parses a "W:H" ratio label (e.g. "4:5") into a numeric tuple for crop UIs. */
/**
 * The pixel size a content type's media is authored at.
 *
 * 1080 on the SHORT side, which is what every design the AI writes already
 * uses (1080x1920, 1080x1350, 1080x1080, 1920x1080). It is here rather than
 * inlined because a composition authored from scratch — a generated clip on a
 * content with no design yet — has to agree with the designs it may later be
 * mixed with: two clips at different sizes in one timeline means one of them
 * is scaled, and which one is a coin flip.
 */
export function canonicalSize(type: ContentType): { width: number; height: number } {
    const [rw, rh] = parseAspectRatio(MEDIA_SPEC[type].aspectRatios[0] ?? "9:16");
    if (!(rw > 0) || !(rh > 0)) return { width: 1080, height: 1920 };
    return rw <= rh
        ? { width: 1080, height: Math.round((1080 * rh) / rw) }
        : { width: Math.round((1080 * rw) / rh), height: 1080 };
}

/**
 * What a design made for this content type IS: a film, a still, or slides.
 *
 * ── Why it lives next to canonicalSize and not in the caller ──────────────
 * The two answers have to agree. A carousel laid out on a reel's canvas is a
 * carousel Instagram will crop, and a still exported from a design that
 * thinks it is a film is an MP4 where a JPEG was wanted. Derived from the
 * same value, in the same file, they cannot drift apart — which they would
 * the first time one of them was special-cased at a call site.
 *
 * Mirrors DesignKindForContentFormat in the backend's design_shape.go, which
 * exists for the same reason and says so in the same words. Keep the two in
 * step: this one decides what is CREATED, and the backend's decides what a
 * post made FROM a design is.
 *
 * A format with no opinion — live, text, which have no media at all — is a
 * film, which is what a design made for one would have been before any of
 * this existed.
 */
export function designKindForContentType(type: ContentType): DesignKind {
    switch (type) {
        case "post":
        case "story":
            return "still";
        case "carousel":
            return "slides";
        default:
            return "film";
    }
}

export function parseAspectRatio(ratio: string): [number, number] {
    const [w, h] = ratio.split(":").map(Number);
    return [w, h];
}

/**
 * Whether a measured width/height ratio is one this content type accepts.
 *
 * Used to decide whether a preview may be laid out at the asset's REAL ratio.
 * An asset outside the range is a mis-shaped asset, not a new target shape: a
 * landscape clip on a Reel must still preview as 9:16 (letterboxed), because the
 * box is telling the user what the platform will publish, and the ratio chip
 * right next to it already says "9:16". Shaping the box to the bad asset instead
 * produced a landscape container under a "9:16" label — the two contradicting
 * each other, with no hint that anything was wrong.
 *
 * Types with no `aspectRange` (live/text have no media) accept anything.
 */
export function isAspectAccepted(type: ContentType, ratio?: number): boolean {
    const spec = MEDIA_SPEC[type];
    if (!spec.aspectRange || !ratio || !Number.isFinite(ratio) || ratio <= 0) return false;
    return ratio >= spec.aspectRange.min && ratio <= spec.aspectRange.max;
}

/**
 * The width/height ratio a preview box should use for this content type, taken
 * from the canonical ratio. Previews must never be laid out at a fixed height —
 * that renders a 9:16 reel inside a landscape box. Where an asset's real
 * dimensions are known (a design revision, or a measured image/video) AND are
 * within the accepted range, prefer those; this is the fallback, the
 * pre-measurement default, and what an out-of-range asset falls back to.
 */
export function previewAspect(type: ContentType): number {
    const spec = MEDIA_SPEC[type];
    const ratio = spec.aspectRatios[0];
    if (!ratio) return 1;
    const [w, h] = parseAspectRatio(ratio);
    return h > 0 ? w / h : 1;
}

/** True when the type is portrait enough that its preview needs a height cap. */
export function isPortrait(type: ContentType): boolean {
    return previewAspect(type) < 1;
}

/** Closest common label for a measured ratio, for friendly error messages. */
function ratioLabel(width: number, height: number): string {
    const r = width / height;
    const known: [string, number][] = [
        ["9:16", 0.5625],
        ["4:5", 0.8],
        ["1:1", 1.0],
        ["4:3", 1.333],
        ["3:2", 1.5],
        ["16:9", 1.777],
        ["2:1", 2.0],
        ["21:9", 2.389],
    ];
    let best = known[0];
    for (const k of known) {
        if (Math.abs(k[1] - r) < Math.abs(best[1] - r)) best = k;
    }
    return `${best[0]} (${width}×${height})`;
}

/**
 * Returns an error message if the asset's aspect ratio is outside the allowed
 * range for the content type, or null if it's acceptable (or unmeasurable).
 */
export function aspectError(
    type: ContentType,
    width?: number,
    height?: number
): string | null {
    const spec = MEDIA_SPEC[type];
    if (!spec.aspectRange || !width || !height) return null;
    const r = width / height;
    if (r < spec.aspectRange.min || r > spec.aspectRange.max) {
        return `That ${spec.kind} is ${ratioLabel(width, height)}. ${type[0].toUpperCase() + type.slice(1)} needs ${spec.aspectLabel}. Please use a ${spec.aspectLabel} asset.`;
    }
    return null;
}
