/**
 * What a v3 design's state means, in the user's terms.
 *
 * ── Why this is a module and not a function in the screen ──────────────────
 * These rules decide what the user is told about work that is happening
 * somewhere else, and getting them wrong is invisible: a design that finished
 * reads as still running, or a failure reads as success. That is worth tests,
 * and this app has jest but no React Native renderer — importing a screen
 * pulls in the whole RN tree and fails. So the rules live here, beside the
 * components that use them, in the same shape as the studio's scene-progress
 * and inspector-tabs modules.
 */

/**
 * What a design IS: a film, a still, or a carousel of slides.
 *
 * Mirrors the backend's DesignKind* constants (design_shape.go). A design was
 * a film and nothing else until "Photos & carousels", so EVERY design that
 * already exists carries no kind at all — the field is absent on the wire,
 * not empty. Read it through `normalizeDesignKind`; comparing a raw value to
 * "film" gets every one of those designs wrong.
 */
export type DesignKind = "film" | "still" | "slides";

/**
 * Coerces whatever the backend sent into a kind, falling back to film.
 *
 * Absent is the normal case, not a defect, and an unrecognised string is a
 * backend that is ahead of this build. Both are films as far as anything on
 * this screen is concerned, and refusing either would blank a row that works.
 */
export function normalizeDesignKind(v: string | null | undefined): DesignKind {
    return v === "still" || v === "slides" ? v : "film";
}

/**
 * What the header and the list rows call it, in the user's words.
 *
 * Not the backend's words. "film", "still" and "slides" are the export
 * pipeline's vocabulary; what the user made is a Video, a Photo or a
 * Carousel, which is also what the content type beside it says.
 */
export const DESIGN_KIND_LABELS: Record<DesignKind, string> = {
    film: "Video",
    still: "Photo",
    slides: "Carousel",
};

/** "Video" | "Photo" | "Carousel", for anything carrying a kind — or none. */
export function designKindLabel(d: { kind?: string } | null | undefined): string {
    return DESIGN_KIND_LABELS[normalizeDesignKind(d?.kind)];
}

export type DesignRenderStatus = "queued" | "rendering" | "done" | "failed";
export type DesignAuthorStatus = "queued" | "writing" | "done" | "failed";
export type DesignPreviewStatus = "queued" | "running" | "done" | "failed";

/** One still from the film, and where in it the frame is. */
export interface DesignPreviewFrame {
    url: string;
    timeMs: number;
}

/** The shape these rules need. Both screens' row/detail types satisfy it. */
export interface DesignStatusFields {
    /**
     * What this design is — see {@link DesignKind}.
     *
     * Optional because it is ABSENT on every design made before photos and
     * carousels existed, and the backend omits it for a film. Never read it
     * directly: `designKindLabel` / `normalizeDesignKind` are what turn the
     * absence into "film", which is what those designs are.
     */
    kind?: string;
    format?: { width: number; height: number; fps: number };
    durationMs?: number;
    projectPrefix?: string;
    authorStatus?: DesignAuthorStatus;
    authorError?: string;
    /**
     * Which pass of writing this is, counting from 1.
     *
     * The backend writes a film again when Hyperframes' gate refuses it — a
     * contrast ratio under the bar, two text blocks overlapping — handing the
     * model the findings rather than handing the user an error. Absent on
     * designs written before that existed, which read as the first pass.
     */
    authorAttempt?: number;
    previewStatus?: DesignPreviewStatus;
    previewError?: string;
    previewFrames?: DesignPreviewFrame[];
    renderStatus?: DesignRenderStatus;
    renderError?: string;
    renderUrl?: string;
    /**
     * Where this design is being edited.
     *
     * "desktop" means someone pulled it onto their own computer in Trendly
     * Studio. The document is still here and still worth reading, but the
     * newest version of the film is on a laptop and the backend refuses
     * every edit from here until it comes back — so this screen has to say
     * so instead of letting someone type into a design that cannot take it.
     *
     * Absent on every design made before design sync existed, which reads
     * as "web" and behaves exactly as it always has.
     */
    locality?: "web" | "desktop";
    checkedOutName?: string;
    checkedOutDevice?: string;
    checkedOutAt?: number;
}

export const isCheckedOut = (d: DesignStatusFields | null | undefined): boolean =>
    d?.locality === "desktop";

/**
 * Who has it, in a sentence someone's colleague would recognise.
 *
 * The device is the name its owner gave their own machine, which is the
 * only part of this that means anything to the person reading it: "Priya"
 * answers who to ask, "Priya's MacBook" answers where it is.
 */
export function checkedOutLine(d: DesignStatusFields | null | undefined): string {
    if (!isCheckedOut(d)) return "";
    const who = d?.checkedOutName?.trim();
    const where = d?.checkedOutDevice?.trim();
    if (who && where) return `${who} is editing this in Trendly Studio on ${where}.`;
    if (who) return `${who} is editing this in Trendly Studio.`;
    if (where) return `This is being edited in Trendly Studio on ${where}.`;
    return "This is being edited in Trendly Studio on someone's computer.";
}

export const isAuthoring = (d: DesignStatusFields | null | undefined): boolean =>
    d?.authorStatus === "queued" || d?.authorStatus === "writing";

export const isRendering = (d: DesignStatusFields | null | undefined): boolean =>
    d?.renderStatus === "queued" || d?.renderStatus === "rendering";

export const isPreviewing = (d: DesignStatusFields | null | undefined): boolean =>
    d?.previewStatus === "queued" || d?.previewStatus === "running";

/**
 * Whether the user has actually SEEN this design.
 *
 * The question Phase 3 exists to answer. Rendering is the expensive step, and
 * approving something you have not looked at is not approval — so the Render
 * button leads with the preview until there is something to have looked at.
 * A design that has already been rendered counts: the film itself is on
 * screen, which is a better look than any filmstrip.
 */
export const hasBeenSeen = (d: DesignStatusFields | null | undefined): boolean =>
    (d?.previewFrames?.length ?? 0) > 0 || !!d?.renderUrl;

export interface DesignStatus {
    /** One short line, for a list row. */
    text: string;
    /** A longer line that may carry the real error, for the detail screen. */
    detail: string;
    busy: boolean;
    bad: boolean;
}

/**
 * Collapses two independent pieces of state into one sentence.
 *
 * Authoring and rendering can each be in flight and the document carries both,
 * so showing one line means ranking them. Writing comes first because a design
 * being written has nothing to render yet — and a FAILED write outranks a
 * stale successful render for the same reason: the user is looking at the
 * result of a request that did not work.
 */
export function designStatus(d: DesignStatusFields | null | undefined): DesignStatus {
    if (!d) return { text: "", detail: "", busy: false, bad: false };

    /*
     * Checked out outranks everything, including a job in flight.
     *
     * Not a tie-break but a fact about the document: the backend refuses a
     * checkout while anything is running, so a design on a laptop has no
     * job to report. Showing "Not rendered" instead would be true and
     * useless — it invites a render of a film whose newest version is not
     * here.
     *
     * Not `bad`: nothing has gone wrong. Not `busy` either — a spinner
     * would promise this clears itself, and it clears when a person
     * decides it does.
     */
    if (isCheckedOut(d)) {
        return {
            text: "On a computer",
            detail: checkedOutLine(d),
            busy: false,
            bad: false,
        };
    }

    if (isAuthoring(d)) {
        // A rewrite must not read as a slow first pass. The backend writes the
        // film again when the gate refuses it, so without this the user
        // watches "Writing…" a second time with no way to tell progress from
        // a stall — and then sees a new version appear that they never asked
        // for.
        //
        // No total is named. How many passes the backend allows is the
        // backend's number, and a "2 of 3" here would be a second copy of it
        // free to disagree.
        if ((d.authorAttempt ?? 1) > 1) {
            return {
                text: "Fixing…",
                detail: "Fixing something that would have stopped it rendering…",
                busy: true,
                bad: false,
            };
        }
        return { text: "Writing…", detail: "Writing the design…", busy: true, bad: false };
    }
    if (d.authorStatus === "failed") {
        const why = d.authorError || "Writing failed.";
        return { text: "Writing failed", detail: why, busy: false, bad: true };
    }
    if (isRendering(d)) {
        return { text: "Rendering…", detail: "Rendering…", busy: true, bad: false };
    }
    if (d.renderStatus === "failed") {
        const why = d.renderError || "The render failed.";
        return { text: "Render failed", detail: why, busy: false, bad: true };
    }
    if (d.renderStatus === "done") {
        return { text: "Ready", detail: "Ready.", busy: false, bad: false };
    }

    // Preview ranks BELOW the render, unlike authoring, because it is not on
    // the way to anything: a design with a finished render does not become
    // more interesting for having a filmstrip too. It ranks above the
    // written-but-unrendered line, since taking frames is what the user is
    // waiting on at that point.
    if (isPreviewing(d)) {
        return { text: "Previewing…", detail: "Taking a look at the film…", busy: true, bad: false };
    }
    if (d.previewStatus === "failed") {
        const why = d.previewError || "We could not preview this design.";
        return { text: "Preview failed", detail: why, busy: false, bad: true };
    }

    if (!d.projectPrefix) {
        return {
            text: "Empty",
            // "below" pointed at a brief box that no longer exists — the
            // panel beside this IS the conversation now, and the first
            // message is the brief.
            detail: "Nothing in it yet — say what you want and it gets written.",
            busy: false,
            bad: false,
        };
    }
    if ((d.previewFrames?.length ?? 0) > 0) {
        return {
            text: "Previewed",
            detail: "Have a look, then render it when you're happy.",
            busy: false,
            bad: false,
        };
    }
    return { text: "Not rendered", detail: "Written, but not rendered yet.", busy: false, bad: false };
}

/** "10s · 1080×1920", or "" when the canvas is not known yet. */
export function designFormatLabel(d: DesignStatusFields | null | undefined): string {
    const width = d?.format?.width ?? 0;
    const height = d?.format?.height ?? 0;
    if (!width || !height) return "";
    const seconds = d?.durationMs ? `${Math.round(d.durationMs / 1000)}s · ` : "";
    return `${seconds}${width}×${height}`;
}

/** The canvas's aspect ratio, defaulting to vertical video. */
export function designAspect(d: DesignStatusFields | null | undefined): number {
    const width = d?.format?.width ?? 0;
    const height = d?.format?.height ?? 0;
    if (!width || !height) return 9 / 16;
    return width / height;
}

export type DesignGate = "checked_out" | "tokens_exhausted" | "plan_locked" | null;

/**
 * Which wall, if any, stands between the user and a render.
 *
 * The backend's own refusal outranks the local wallet read, because the wallet
 * may have emptied since the screen hydrated — and because only the backend
 * knows whether the refusal was an empty wallet or a plan that never allowed
 * this at all. With no refusal yet, an exhausted wallet is caught here so the
 * user is not invited to press a button that can only be refused.
 */
export function resolveDesignGate(
    backendReason: string | null | undefined,
    tokenState: string | null | undefined,
    design?: DesignStatusFields | null
): DesignGate {
    /*
     * A design on someone's laptop outranks both of the money walls.
     *
     * They are answers to different questions — "can you afford this" and
     * "is this yours to edit" — and buying more tokens does not make a
     * film on a laptop editable here. Told about the wallet first, a user
     * would pay to clear a wall that is not the one in their way.
     */
    if (isCheckedOut(design)) return "checked_out";
    if (backendReason === "checked_out") return "checked_out";
    if (backendReason === "tokens_exhausted") return "tokens_exhausted";
    if (backendReason) return "plan_locked";
    if (tokenState === "exhausted") return "tokens_exhausted";
    return null;
}
