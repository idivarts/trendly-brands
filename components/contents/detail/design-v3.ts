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
import { canonicalSize, designKindForContentType } from "./media-spec";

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
        // What it IS, beside where it is laid out — and from the same place,
        // because the two have to agree. A carousel on a reel's canvas is a
        // carousel Instagram will crop; a photo post whose design thinks it
        // is a film exports an MP4 the post cannot publish.
        //
        // Sent even for a film, rather than omitted. The backend reads an
        // absent kind as a film either way, but "send it unless it happens
        // to be the default" is a rule with a special case in it, and the
        // special case is the one nobody tests.
        kind: designKindForContentType(contentType),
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

/**
 * What a post should SHOW for its film, given what the design has produced.
 *
 * Two things can stand in for the film and they are not equal:
 *
 *   render  — the exported MP4. The file that actually publishes.
 *   player  — the live player page, which exists as soon as the film is
 *             written and costs nothing.
 *
 * The render wins. Both show the same film, but only one of them is the
 * thing that goes out, so showing it is also the honest answer to "is this
 * post ready?" — and a post that plays its player while its render sits
 * unmentioned reads as unfinished when it is not.
 *
 * A post can be in the third state for a long time and that is normal, not
 * an error: a design is created empty the moment someone presses "Design
 * with AI", and stays empty until the chat has written it something.
 */
export type FilmToShow =
    | { kind: "render"; url: string }
    | { kind: "player"; url: string }
    | { kind: "nothing" };

export function filmToShow(ref: {
    renderUrl?: string;
    previewUrl?: string;
} | null | undefined): FilmToShow {
    // The URL comes back WITH the choice, rather than the caller re-reading
    // the field it just asked about. Two reads is how a component ends up
    // deciding on one thing and drawing another, and TypeScript cannot see
    // the second read is safe from the first one's answer.
    if (ref?.renderUrl) return { kind: "render", url: ref.renderUrl };
    if (ref?.previewUrl) return { kind: "player", url: ref.previewUrl };
    return { kind: "nothing" };
}

/**
 * Which rendered film this post currently carries, as one comparable value.
 *
 * A render is baked OUT OF BAND: the worker — or Trendly Studio — writes the
 * MP4 and the new `attachments` straight to the content document while the
 * editor is open. The page therefore watches for the film changing and
 * re-adopts the server's attachments when it does, so a render shows up and
 * becomes publishable without a reload.
 *
 * ⚠️ Every pointer, and NOT a `??` chain. There are three, because three
 * generations of the editor each bake to their own field, and a chain
 * returns the first non-empty one — so a v3 render landing on a post that
 * already has a composition URL is invisible. That is not hypothetical: the
 * page showed the new film (MediaStage reads the document) while the publish
 * gate still said "a reel needs a video" (the gate reads the local
 * attachments copy, which was never refreshed).
 *
 * Empty means nothing has been rendered — distinct from "something was, and
 * is unchanged", which is what the separators alone would look like.
 */
export function renderedFilmKey(
    item:
        | {
              compositionRef?: { renderUrl?: string } | null;
              designRef?: { renderUrl?: string } | null;
              designV3Ref?: { renderUrl?: string } | null;
          }
        | null
        | undefined,
): string {
    const urls = [
        item?.compositionRef?.renderUrl ?? "",
        item?.designRef?.renderUrl ?? "",
        item?.designV3Ref?.renderUrl ?? "",
    ];
    if (urls.every((u) => u === "")) return "";
    return urls.join("\u0000");
}

/**
 * What a post should SHOW for a design that is NOT a film.
 *
 * `filmToShow` above answers for one video and knows only two URLs. A design
 * is now a film, a photograph or a carousel of slides, and the three do not
 * draw the same way:
 *
 *   slides  — one tile per slide. A carousel's second-to-last slide is as
 *             much the post as its first; drawing one file and calling it
 *             "the film" hides the rest of the work.
 *   photo   — an image element. ⚠️ A still's render URL ends in `.png`, and
 *             an HTML `<video>` pointed at a PNG fails to decode with
 *             MediaError 4 and renders NOTHING — so the photograph the user
 *             just exported does not appear on the post at all. That is not
 *             hypothetical: it is what dev did before this function existed.
 *   render  — the MP4, as before.
 *
 * Decided from the ATTACHMENTS, not from the design's kind: the attachments
 * are what publishes, so showing them is the same honesty argument
 * `filmToShow` makes for preferring the render over the player. The URL
 * extension is only a backstop for a design whose render landed while its
 * attachments had not been written yet — without it, that window draws the
 * broken player again.
 */
export type DesignMediaToShow =
    | { kind: "slides" }
    | { kind: "photo"; url: string }
    | { kind: "render"; url: string }
    | { kind: "player"; url: string }
    | { kind: "nothing" };

const IMAGE_URL_RE = /\.(png|jpe?g|webp|gif|avif|heic)(\?|#|$)/i;

/** urlLooksLikeAnImage is the backstop, not the decision. See above. */
export function urlLooksLikeAnImage(url: string | undefined): boolean {
    return !!url && IMAGE_URL_RE.test(url);
}

export function designMediaToShow(
    ref: { renderUrl?: string; previewUrl?: string } | null | undefined,
    attachments: { type?: string; imageUrl?: string; playUrl?: string; appleUrl?: string }[]
        | null
        | undefined,
    multi: boolean
): DesignMediaToShow {
    const atts = (attachments ?? []).filter(
        (a) => !!(a?.imageUrl || a?.playUrl || a?.appleUrl)
    );

    // A carousel draws every slide it has, even one, because the strip is
    // also what says "this is a carousel" — a lone tile in a strip reads as
    // an unfinished carousel, where a lone full-bleed frame reads as a post.
    if (multi && atts.length > 0) return { kind: "slides" };

    // Keyed on the URL that exists, not on `type`: an attachment typed
    // "video" with no URL yet is not media, and one typed "image" whose only
    // URL is a playUrl is a video whatever it calls itself. Same precedence
    // as publish-readiness' carouselChildren, so the stage and the gate
    // cannot disagree about what a single export is.
    if (atts.length === 1) {
        const a = atts[0];
        if (a.imageUrl && !a.playUrl) return { kind: "photo", url: a.imageUrl };
        const url = a.playUrl || a.appleUrl;
        if (url) return { kind: "render", url };
    }

    if (ref?.renderUrl) {
        return urlLooksLikeAnImage(ref.renderUrl)
            ? { kind: "photo", url: ref.renderUrl }
            : { kind: "render", url: ref.renderUrl };
    }
    if (ref?.previewUrl) return { kind: "player", url: ref.previewUrl };
    return { kind: "nothing" };
}
