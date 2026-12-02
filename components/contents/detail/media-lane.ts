/**
 * Media lanes — how a content's current media was produced.
 *
 * A content's media comes from exactly one of two creation surfaces, and the
 * Media Stage shows only the lane that owns it (picking one hides the other):
 *
 *   "design" → made by the AI, on a canvas (`designRef`)
 *   "upload" → a file the user picked themselves
 *
 * `null` means no lane is committed yet — the Media Stage shows the lane chooser.
 *
 * There used to be a third, "generate", for photoreal images. It was not a
 * lane: it was one way of making a design, and modelling it as a peer of
 * "design" is what made "a generated photo with a headline over it" — the most
 * ordinary request there is — impossible to express. HOW the AI makes the media
 * is an approach, a tab on the composer; approaches converge on one document.
 *
 * The lane is derived entirely from the data. Evidence is always required, so a
 * content with no media can never have a lane claimed for it, and an upload
 * that is still unsaved needs nothing written early just to render correctly.
 */
import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import { IContentDesignRef } from "@/shared-libs/firestore/trendly-pro/models/design";
import { IContentCompositionRef } from "@/shared-libs/firestore/trendly-pro/models/composition";
import { IContentDesignV3Ref } from "@/shared-libs/firestore/trendly-pro/models/design-v3";
import { ContentType } from "@/components/content-calendar/types";
import { MEDIA_SPEC } from "./media-spec";

export type MediaLane = "design" | "upload";

/** The `source` values a content doc can carry. Mirrors the Firestore model. */
export type MediaSource = "ai" | "ai-image" | "upload" | "canva";

export interface ResolveLaneArgs {
    designRef?: IContentDesignRef;
    /**
     * Pointer to a Design Studio v3 film. Checked FIRST, because it is the
     * only one of the three that is still being written to — the other two
     * describe designs made by surfaces that no longer exist.
     */
    designV3Ref?: IContentDesignV3Ref;
    /**
     * Pointer to an authored timeline. A content can have one with NO design —
     * a generated clip, or a cut of uploaded footage — and that is a whole
     * video, not an absence of media.
     */
    compositionRef?: IContentCompositionRef;
    attachments: Attachment[];
    source?: MediaSource;
}

/**
 * The lane that owns this content's media, or null when there is none yet.
 *
 * A design pointer wins over attachments, because a rendered design has both
 * (the render IS the attachment) and it must stay editable in the Studio.
 *
 * `source` is no longer consulted. Photoreal generation now writes a DESIGN
 * DOCUMENT holding the image, so a generated image arrives with a `designRef`
 * and resolves as "design" on the first line — editable on the canvas, which is
 * the whole point of generating it there.
 *
 * Content generated under the old path kept its image as a bare attachment with
 * no `designRef`, so it reads as an upload: intact, previewable and
 * publishable, but no longer editable. That is the agreed trade. The
 * alternative was carrying a third lane forever to serve rows that a backfill
 * could not make editable anyway, since there was never a design document to
 * restore.
 */
export function resolveMediaLane({
    designRef,
    designV3Ref,
    compositionRef,
    attachments,
}: ResolveLaneArgs): MediaLane | null {
    // A v3 film first, and on the id alone — not on having a player.
    //
    // A design is linked to the post the moment it is created, and the AI
    // then takes a minute to write the film. Requiring a previewUrl here
    // would read that minute as "no media on this post" and offer the lane
    // chooser again: a user who just pressed Design with AI, came back, and
    // is being asked to choose how to make the media they are already making.
    if (designV3Ref?.designId) return "design";
    if (designRef?.revisionId) return "design";
    // A timeline with clips on it IS the media, even with no design: a
    // generated clip or a cut of footage is a whole video. It resolves to the
    // design lane because the Studio is where a timeline is edited — reading
    // as "nothing here yet" offered the user two cards to start over with,
    // beside a clip they had already paid for.
    if (compositionRef?.revisionId && compositionRef.clipCount > 0) return "design";
    if (attachments.length > 0) return "upload";
    return null;
}

/**
 * Which lanes a content type can OFFER on the chooser.
 *
 * Two, for both image and video. The image/video asymmetry is gone: photoreal
 * generation used to be a lane of its own, available only for images, and is
 * now an APPROACH inside "Design with AI" (see composer/approach-spec.ts).
 * Approaches converge on one document; lanes do not. Keeping generation as a
 * lane is what made "a photo with a headline on it" an impossible combination.
 *
 * Note this is deliberately NOT the same set as `resolveMediaLane` can return —
 * see the comment there.
 */
export function lanesFor(type: ContentType): MediaLane[] {
    const spec = MEDIA_SPEC[type];
    if (spec.kind === "none") return [];
    return ["design", "upload"];
}

/** Lane-appropriate label for the action that clears the media back to empty. */
export function clearLabelFor(lane: MediaLane, type: ContentType): string {
    const spec = MEDIA_SPEC[type];
    if (lane === "design") return "Clear canvas";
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
 * and a design that has not been rendered has NONE. It is a whole film with
 * no attachment to its name, so an attachment count reads it as an empty
 * post and leaves "Upload your own" live beside it. An upload taken there
 * lands on `attachments`, which is what the publish pipeline reads, while
 * the stage goes on showing the film: the post then publishes a file the
 * page never showed. A pure function with a test is cheap insurance against
 * the next kind of media arriving and being forgotten.
 */
export interface LaneReversibleArgs {
    /** The content has attachments. */
    hasMedia: boolean;
    designRef?: IContentDesignRef;
    designV3Ref?: IContentDesignV3Ref;
    compositionRef?: IContentCompositionRef;
    /** A brief is with the AI — work is coming, even if nothing is here yet. */
    briefPending?: boolean;
    /** The content is scheduled or posted, so nothing is editable. */
    readOnly?: boolean;
}

export function laneIsReversible({
    hasMedia,
    designRef,
    designV3Ref,
    compositionRef,
    briefPending = false,
    readOnly = false,
}: LaneReversibleArgs): boolean {
    if (readOnly || briefPending || hasMedia) return false;
    if (designRef?.revisionId) return false;
    if (designV3Ref?.designId) return false;
    // A timeline with clips is media too, by the same argument as
    // resolveMediaLane: a generated clip is a whole video.
    if (compositionRef?.revisionId && compositionRef.clipCount > 0) return false;
    return true;
}
