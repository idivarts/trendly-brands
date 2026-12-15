/**
 * Focus — a structured "what the user is pointing the AI at".
 *
 * Every AI-chat surface (Design Studio element, Strategy passage, Calendar post,
 * a Comment) can attach one or more `Focus` objects to a message. Each Focus has:
 *   - `focusText`  — the human label shown in the UI (chip + on the sent message)
 *   - `focusArea`  — the structured target, persisted on the message and rendered
 *                    into the AI prompt so the model knows the EXACT node / slide /
 *                    content / comment being referenced.
 *
 * `focusArea` is a discriminated union keyed by `type`. `comment` focuses can
 * `inherit` another area, so "the AI is focused on a comment which itself points
 * at a design element / strategy passage" is expressible.
 *
 * Keep this in sync with the backend mirror `trendlymodels.AIFocus` /
 * `AIFocusArea` (backend-sls/internal/models/trendlymodels/ai_conversation.go).
 */

export type FocusAreaType =
    | "design-element"
    | "film-element"
    | "footage"
    | "strategy-snippet"
    | "calendar-content"
    | "content"
    | "comment";

/** A specific element inside a content's HTML design (Design Studio). */
export interface DesignElementFocusArea {
    type: "design-element";
    contentId: string;
    /** The design revision the element lives on (for exact addressing). */
    revisionId?: string;
    /** Stable id of the element in the design frame (data-el). */
    elementId: string;
    /** Zero-based slide/frame index for multi-slide / video designs. */
    slideIndex?: number;
    slideCount?: number;
    /** "image" | "video" | "carousel" — the design doc type. */
    docType?: string;
    /** The element's visible text, if any (empty for images/containers). */
    text?: string;
}

/**
 * An element of a Design Studio v3 FILM.
 *
 * ── Why not design-element ────────────────────────────────────────────────
 * design-element addresses an element of a CONTENT's own HTML design
 * revision, keyed by contentId. A film is a first-class object with its own
 * id, and putting a designId in contentId would have every reader of a
 * focus — the prompt, the tools, the message history — believing a content
 * exists that does not. Mirrors AIFocusArea's film-element fields in
 * backend-sls internal/models/trendlymodels/ai_conversation.go.
 */
export interface FilmElementFocusArea {
    type: "film-element";
    designId: string;
    /** The element's own id, which is how an edit addresses it. */
    elementId: string;
    /** The scene it sits in, which is how a person refers to it. */
    sceneId?: string;
    /** Lower-cased tag name — h1, p, img. */
    tag?: string;
    /** Its text, if any. */
    text?: string;
}

/**
 * A video the user attached to the message.
 *
 * ── Why an attachment is a focus and not an image ────────────────────────
 * Images ride on the message as URLs because a multimodal model can look
 * at them. A video it cannot: handing over a URL gets nothing, and handing
 * over frames would be a dozen images a turn. What exists instead is the
 * ingest — duration, transcript and a shot list of what is on screen and
 * when — which the model reads with get_footage, by id. So the thing that
 * travels is the id.
 */
export interface FootageFocusArea {
    type: "footage";
    /** The media-library asset id, which is what get_footage takes. */
    assetId: string;
}

/** A selected passage in a strategy document (offset-anchored). */
export interface StrategySnippetFocusArea {
    type: "strategy-snippet";
    strategyId: string;
    snippet: string;
    anchorStart?: number;
    anchorEnd?: number;
}

/** A scheduled post referenced from the calendar. */
export interface CalendarContentFocusArea {
    type: "calendar-content";
    contentId: string;
    title?: string;
    contentType?: string;
    /** ISO date (YYYY-MM-DD) the post is scheduled for. */
    date?: string;
}

/** A content item, referenced generically (not tied to a specific element). */
export interface ContentFocusArea {
    type: "content";
    contentId: string;
    title?: string;
}

/** A comment — optionally inheriting the target the comment itself points at. */
export interface CommentFocusArea {
    type: "comment";
    commentId: string;
    text?: string;
    /** What the comment is anchored to (a design element, a strategy passage…). */
    inherits?: FocusArea;
}

export type FocusArea =
    | DesignElementFocusArea
    | FilmElementFocusArea
    | FootageFocusArea
    | StrategySnippetFocusArea
    | CalendarContentFocusArea
    | ContentFocusArea
    | CommentFocusArea;

export interface Focus {
    id: string;
    /** Human label shown in the UI. */
    focusText: string;
    /** Structured target sent to the AI + persisted on the message. */
    focusArea: FocusArea;
}

const clip = (s: string | undefined, n = 160): string =>
    (s ?? "").trim().length > n ? (s ?? "").trim().slice(0, n) + "…" : (s ?? "").trim();

/**
 * A precise, human-readable description of a focus area for the AI prompt. Used
 * both as the display fallback and as the derived string sent to the backend so
 * the model can target the exact node/slide/content even before it consumes the
 * structured object.
 */
export function describeFocusArea(area: FocusArea): string {
    switch (area.type) {
        case "film-element": {
            const where = area.sceneId?.trim() ? ` in the ${area.sceneId} scene` : "";
            const reads = area.text?.trim() ? `, which reads: "${clip(area.text)}"` : "";
            return `the <${area.tag || "element"}> with id ${area.elementId}${where} of film ${area.designId}${reads} — change THAT and nothing else`;
        }
        case "design-element": {
            const where =
                area.slideIndex != null
                    ? ` on slide ${area.slideIndex + 1}${area.slideCount ? `/${area.slideCount}` : ""}`
                    : "";
            const reads = area.text?.trim() ? `, which reads: "${clip(area.text)}"` : "";
            return `a design element (id: ${area.elementId})${where} of content ${area.contentId}${reads}`;
        }
        case "footage":
            // Long on purpose, and mirrored in the backend's AIFocusArea:
            // told only "a video", a model asks the user to describe their
            // own upload. The id plus the verb is what stops that.
            return `a video the user ATTACHED to this message (assetId ${area.assetId}). You cannot see it, but it has been analysed: call get_footage to read its length, its transcript and a shot list saying what is on screen and when. Do that before answering anything about it, and never ask the user to describe it`;
        case "strategy-snippet":
            return `a passage in strategy ${area.strategyId}: "${clip(area.snippet)}"`;
        case "calendar-content": {
            const bits = [
                area.title ? `"${clip(area.title, 80)}"` : "",
                area.contentType || "",
                area.date || "",
            ]
                .filter(Boolean)
                .join(", ");
            return `the scheduled post ${area.contentId}${bits ? ` (${bits})` : ""}`;
        }
        case "content":
            return `content ${area.contentId}${area.title ? ` ("${clip(area.title, 80)}")` : ""}`;
        case "comment": {
            const t = area.text?.trim() ? `: "${clip(area.text)}"` : "";
            const inh = area.inherits ? `, which refers to ${describeFocusArea(area.inherits)}` : "";
            return `comment ${area.commentId}${t}${inh}`;
        }
        default:
            return "the referenced item";
    }
}

/** Serialize a list of focuses into the prompt-fallback string (one per line). */
export function focusesToPromptString(focuses: Focus[]): string {
    return focuses.map((f) => `- ${describeFocusArea(f.focusArea)}`).join("\n");
}
