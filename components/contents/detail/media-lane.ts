/**
 * Media lanes — how a content's current media was produced.
 *
 * A content's media comes from exactly one of two creation surfaces, and the
 * Media Stage shows only the lane that owns it (picking one hides the other):
 *
 *   "design" → made by the AI, in Design Studio (`designV3Ref`)
 *   "upload" → a file the user picked themselves
 *
 * `null` means no lane is committed yet — the Media Stage shows the lane chooser.
 *
 * ── What v2 left behind, and why it reads as an upload ────────────────────
 * Two older pointers used to claim this lane: `designRef`, an HTML revision
 * stored under the content, and `compositionRef`, a timeline beside it. Both
 * are gone, along with the editor that could open them, so neither is
 * consulted here any more.
 *
 * A post made that way is NOT broken by this. The render it produced is in
 * `attachments`, which is what publishes, so the post keeps its media, still
 * previews and still posts — it reads as an upload, because from here on that
 * is what it is: a file with no editor behind it. A v2 post that was never
 * rendered has no attachment and reads as empty, which is the honest answer:
 * the only thing that could have turned it into media no longer exists.
 *
 * That is the agreed trade. The alternative was keeping v2's renderer alive
 * for rows a migration could not have made editable anyway.
 *
 * There was also briefly a third lane, "generate", for photoreal images. It
 * was not a lane: it was one way of making a design, and modelling it as a
 * peer of "design" is what made "a generated photo with a headline over it" —
 * the most ordinary request there is — impossible to express.
 *
 * The lane is derived entirely from the data. Evidence is always required, so
 * a content with no media can never have a lane claimed for it, and an upload
 * that is still unsaved needs nothing written early just to render correctly.
 */
import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import { IContentDesignV3Ref } from "@/shared-libs/firestore/trendly-pro/models/design-v3";
import { ContentType } from "@/components/content-calendar/types";
import { MEDIA_SPEC } from "./media-spec";

export type MediaLane = "design" | "upload";

/** The `source` values a content doc can carry. Mirrors the Firestore model. */
export type MediaSource = "ai" | "ai-image" | "upload" | "canva";

export interface ResolveLaneArgs {
    /** Pointer to this post's Design Studio film, when it has one. */
    designV3Ref?: IContentDesignV3Ref;
    attachments: Attachment[];
    source?: MediaSource;
}

/**
 * The lane that owns this content's media, or null when there is none yet.
 *
 * The film wins over attachments, because a rendered film has both — the
 * render IS the attachment — and it must stay editable in the Studio.
 *
 * `source` is not consulted. It records how media was made, and both of the
 * surfaces it could name ("ai" for a v2 design, "ai-image" for the old
 * photoreal path) are gone; what is left is a pointer or a file.
 */
export function resolveMediaLane({
    designV3Ref,
    attachments,
}: ResolveLaneArgs): MediaLane | null {
    // On the id ALONE, not on having a player. A design is linked to the post
    // the moment it is created and the AI then takes a minute to write the
    // film; requiring a player would read that minute as "no media on this
    // post" and offer the lane chooser again — asking a user who just pressed
    // Design with AI how they would like to make the media they are already
    // making.
    if (designV3Ref?.designId) return "design";
    if (attachments.length > 0) return "upload";
    return null;
}

/**
 * Which lanes a content type can OFFER on the chooser.
 *
 * Two, for both image and video. The image/video asymmetry is gone: photoreal
 * generation used to be a lane of its own, available only for images, and is
 * now one way Design Studio writes a film.
 */
export function lanesFor(type: ContentType): MediaLane[] {
    const spec = MEDIA_SPEC[type];
    if (spec.kind === "none") return [];
    return ["design", "upload"];
}

/** Lane-appropriate label for the action that clears the media back to empty. */
export function clearLabelFor(lane: MediaLane, type: ContentType): string {
    const spec = MEDIA_SPEC[type];
    // Unlinking, not deleting: the film keeps existing in Design Studio. A
    // design outlives the post it was made for, which is the point of its
    // schema.
    if (lane === "design") return "Take it off this post";
    if (spec.multi) return "Remove all slides";
    return spec.kind === "video" ? "Remove video" : "Remove image";
}

/**
 * Whether the lane can still be switched.
 *
 * A lane is a preference until there is work in it, and a fact afterwards:
 * switching away from media that exists would have to throw it away, and
 * "Clear" already says that honestly. So the pills come down as soon as the
 * content has anything.
 *
 * ⚠️ EVERY KIND OF MEDIA HAS TO BE NAMED HERE, and that is the trap. The
 * obvious test is "are there attachments", which is what `hasMedia` means —
 * and a film that has not been rendered has NONE. It is a whole film with no
 * attachment to its name, so an attachment count reads it as an empty post
 * and leaves "Upload your own" live beside it. An upload taken there lands on
 * `attachments`, which is what the publish pipeline reads, while the stage
 * goes on showing the film: the post then publishes a file the page never
 * showed. A pure function with a test is cheap insurance against the next
 * kind of media arriving and being forgotten.
 */
export interface LaneReversibleArgs {
    /** The content has attachments. */
    hasMedia: boolean;
    designV3Ref?: IContentDesignV3Ref;
    /** The content is scheduled or posted, so nothing is editable. */
    readOnly?: boolean;
}

export function laneIsReversible({
    hasMedia,
    designV3Ref,
    readOnly = false,
}: LaneReversibleArgs): boolean {
    if (readOnly || hasMedia) return false;
    if (designV3Ref?.designId) return false;
    return true;
}
