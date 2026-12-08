/**
 * Opening Design Studio v3 from a post.
 *
 * ── The one decision this file exists for ─────────────────────────────────
 * A content does not own its design any more. In v2 the design lived UNDER
 * the content (`contents/{id}/designs/{revId}`), so "the design of this post"
 * was a path and there was nothing to resolve. In v3 a design is its own
 * document carrying a `contentId`, which means a post can have none, one, or
 * several — and pressing "Design with AI" has to decide which.
 *
 * None  → make one, linked to the post, on that content type's canvas.
 * One   → open it.
 * Several → open the one most recently worked on.
 *
 * "Most recently worked on" rather than "first created" because the post
 * shows ONE film, and the one the user last edited is the one they mean. The
 * backend already returns them `updatedAt`-descending, but this does not rely
 * on that: a list that arrives in another order (a cache, a different
 * endpoint, a future `?order=`) would otherwise silently open a film the user
 * abandoned, and nothing on screen would say why.
 *
 * ── Why the canvas comes from the content type ────────────────────────────
 * A reel is 1080x1920 and a post is 1080x1080. Creating every design at the
 * studio's own default (vertical) would hand someone making a square post a
 * portrait canvas, and the first thing they would do is change it — after
 * the AI had already written a film at the wrong shape.
 */
import { ContentType } from "@/components/content-calendar/types";
import { designNameFromText } from "@/components/designs/design-naming";
import { canonicalSize } from "./media-spec";

/** The fields of a design this module needs. Deliberately minimal. */
export interface LinkedDesign {
    id: string;
    updatedAt?: number;
    createdAt?: number;
}

/**
 * Which of a post's designs to open, or null when it has none.
 *
 * Ties and missing timestamps fall back to the order given, which is the
 * backend's own ordering — so a list of designs that have never been edited
 * opens the first one rather than an arbitrary one.
 */
export function pickDesignForContent(designs: LinkedDesign[] | null | undefined): string | null {
    if (!designs || designs.length === 0) return null;
    let best = designs[0];
    let bestAt = stamp(best);
    for (const d of designs.slice(1)) {
        const at = stamp(d);
        if (at > bestAt) {
            best = d;
            bestAt = at;
        }
    }
    return best.id ?? null;
}

function stamp(d: LinkedDesign): number {
    return d.updatedAt ?? d.createdAt ?? 0;
}

/** The fallback when a post has no title to borrow. */
export const UNTITLED_POST_DESIGN = "Design for this post";

/**
 * The body for creating a design linked to a post of this type.
 *
 * ⚠️ `contentTitle` is what makes the name mean anything. The comment below
 * has said "named after the post" since this file was written, and the value
 * under it was the constant "Design for this post" — so every film a brand
 * made from a post arrived in a brand-wide list under the same name, and the
 * list could not be used to find one. Passing the title is the whole fix;
 * the fallback is only for an untitled post.
 */
export function newDesignBody(contentType: ContentType, contentId: string, contentTitle?: string) {
    const { width, height } = canonicalSize(contentType);
    return {
        // Named after the post, not "Untitled design": the studio's list is
        // brand-wide, so a film made from a post needs to say which one.
        name: designNameFromText(contentTitle, UNTITLED_POST_DESIGN),
        contentId,
        width,
        height,
        // 30 everywhere. The canvas varies by content type; the frame rate
        // does not, and social video is 30 by convention.
        fps: 30,
    };
}
