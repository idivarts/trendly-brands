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
 * What a design IS, and how to read it, come from the shared mirror of the
 * backend model — NOT from a copy kept here.
 *
 * They were briefly declared in this file, which is how a mirror stops
 * mirroring: the union and the fallback have to match design_shape.go exactly,
 * and two declarations of them drift the first time the backend gains a kind.
 * Re-exported rather than merely imported so the screens in this folder keep
 * one import, and so a reader of this file still finds the rule it depends on.
 */
export {
    normalizeDesignKind,
    type DesignKind,
} from "@/shared-libs/firestore/trendly-pro/models/design-v3";

import {
    normalizeDesignKind as readDesignKind,
    normalizeSlideKind as readSlideKind,
    type DesignKind as Kind,
} from "@/shared-libs/firestore/trendly-pro/models/design-v3";

/**
 * What the header and the list rows call it, in the user's words.
 *
 * Not the backend's words. "film", "still" and "slides" are the export
 * pipeline's vocabulary; what the user made is a Video, a Photo or a
 * Carousel, which is also what the content type beside it says.
 */
export const DESIGN_KIND_LABELS: Record<Kind, string> = {
    film: "Video",
    still: "Photo",
    slides: "Carousel",
};

/** "Video" | "Photo" | "Carousel", for anything carrying a kind — or none. */
export function designKindLabel(d: { kind?: string } | null | undefined): string {
    return DESIGN_KIND_LABELS[readDesignKind(d?.kind)];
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
    /**
     * The film's scenes, carrying only what these rules read: whether each
     * slide is a still or a motion clip (`data-slide` on the scene element).
     *
     * Here because what an export COSTS depends on it — an all-still carousel
     * is N screenshots and is charged nothing, where one motion slide makes it
     * a render. Absent on a design nobody has written yet, which costs nothing
     * to export because there is nothing to export.
     */
    scenes?: { slide?: string }[];
    /**
     * The files this design has produced, by cut.
     *
     * Read for ONE question: whether a failed render still landed something.
     * A partial carousel export is `renderStatus: "failed"` WITH exports on
     * it, and nothing else on the document distinguishes it from a render that
     * produced nothing at all.
     */
    exports?: { index: number; cutKey?: string }[];
}

/**
 * Whether exporting this design costs the wallet anything.
 *
 * ── Why the frontend answers this at all ──────────────────────────────────
 * Because the gate has to be right BEFORE the press. The authoritative number
 * is the `cost` the render endpoint answers with, and that arrives after the
 * button has already been drawn locked or unlocked. So this mirrors the rule
 * the backend charges on — not the number — and a backend refusal still
 * outranks it (see {@link resolveExportGate}).
 *
 * ── The rule ─────────────────────────────────────────────────────────────
 * A still is a screenshot: one frame, no encode, nothing charged. A carousel
 * of stills is N of those. A film — or a carousel with one motion slide in it
 * — is a render, and renders cost.
 *
 * ⚠️ An ABSENT slide kind is a STILL, not a film. `data-slide` is omitted for
 * the common case, so reading absence as motion would charge every photo
 * carousel ever made.
 */
export function designExportIsFree(d: DesignStatusFields | null | undefined): boolean {
    const kind = readDesignKind(d?.kind);
    if (kind === "still") return true;
    if (kind !== "slides") return false;
    const scenes = d?.scenes ?? [];
    // A slides design with no scenes read yet is not claimed to be free: we
    // cannot see what is in it, and promising free and then charging is worse
    // than saying nothing.
    if (scenes.length === 0) return false;
    return scenes.every((s) => readSlideKind(s?.slide) === "still");
}

/**
 * What to say the export costs, in a word.
 *
 * "free" or "". Never a number: the only authoritative figure is the one the
 * render endpoint answers with, and a price quoted here from our own
 * arithmetic is a price free to disagree with the bill.
 */
export function exportCostWord(d: DesignStatusFields | null | undefined): "free" | "" {
    return designExportIsFree(d) ? "free" : "";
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

/**
 * The most slides one carousel may hold.
 *
 * Mirrors the backend's `MaxCarouselSlides` (design_export_plan.go) and the
 * render worker's `MAX_CAROUSEL_SLIDES` (exports-plan.ts). It is Instagram's
 * own limit and the binding one, and it is enforced where the export is
 * PLANNED — so an eleventh slide is never rendered, never charged, and
 * therefore can never be MISSING either.
 */
export const MAX_CAROUSEL_SLIDES = 10;

/**
 * How many files an export of this design will produce.
 *
 * ⚠️ THE EXPORT PLAN, not the scene list, and the difference is not academic.
 * `PlanExports` (design_export_plan.go, mirrored in the render worker's
 * exports-plan.ts) answers:
 *
 *   a film     one video of the whole timeline — one file, whatever its
 *              scenes. A four-scene film produces ONE export, not four.
 *   a still    one PNG.
 *   slides     one file per top-level scene, then `CappedPlan` drops
 *              everything past {@link MAX_CAROUSEL_SLIDES}. A design whose
 *              scenes were never parsed falls back to the still plan — one
 *              file, not none.
 *
 * Read from `scenes.length`, as this used to be, a four-scene film that had
 * been exported and then failed a second export reported three of its
 * "slides" as having not rendered — about a film that has no slides at all —
 * and a twelve-scene carousel named slides 11 and 12 as failures when the plan
 * never asked for them.
 */
export function expectedExportCount(d: DesignStatusFields | null | undefined): number {
    if (readDesignKind(d?.kind) !== "slides") return 1;
    const scenes = d?.scenes?.length ?? 0;
    if (scenes === 0) return 1;
    return Math.min(scenes, MAX_CAROUSEL_SLIDES);
}

/** A failed export that still landed some of its files. */
export interface PartialExport {
    /** How many of the PLANNED files reached us. */
    landed: number;
    /** How many the export plan asked for — see {@link expectedExportCount}. */
    expected: number;
    /** The slide numbers that did not render, as a person counts them (1-based). */
    missing: number[];
    /** The whole thing as one sentence. */
    line: string;
}

/**
 * A render that failed with files already on it.
 *
 * ── Why this is its own question ──────────────────────────────────────────
 * `renderStatus: "failed"` has always meant "nothing came out". A multi-file
 * export broke that: a six-slide carousel whose last three slides died hands in
 * the three that worked and is then marked failed, so the document says failed
 * AND carries exports. Every surface that reads the status alone reports an
 * export that produced nothing, over a post that has three finished slides on
 * it.
 *
 * ── Where the words come from ─────────────────────────────────────────────
 * `renderError` first, always, because the backend wrote it knowing exactly
 * which files failed — the slide numbers in it are the authority. The derived
 * sentence is only for a document that carries no reason, and it counts the
 * missing slides from the exports' own indices against the EXPORT PLAN (see
 * {@link expectedExportCount}).
 *
 * ── Why "failed with files on it" is not always partial ───────────────────
 * A failed render does not clear the exports a previous one landed. So a film
 * that rendered, was edited, and then failed its second export is `failed`
 * WITH its one export still on it — and nothing was lost. Only a document
 * whose landed files fall SHORT of the plan is partial, which is also the only
 * state the backend's own partial-report endpoint will accept (exports_partial
 * .go refuses a report in which every planned slide landed). Everything else
 * is a plain failure and is drawn as one — which is what keeps a film or a
 * still from ever being described in slides, having neither.
 *
 * ⚠️ IT NAMES NO FIGURE FOR THE REFUND, deliberately. The failed part of a
 * partial export is refunded, and the refund CLEARS `chargedTokens` — so by
 * the time this document is read there is no number left on it to report, and
 * any figure here would be one we made up. Saying the charge was returned is
 * the part that matters: a silent correction is indistinguishable from never
 * having been refunded.
 */
export function partialExport(d: DesignStatusFields | null | undefined): PartialExport | null {
    if (d?.renderStatus !== "failed") return null;
    // The MASTER cut's files. A per-platform cut's exports belong to that cut's
    // own lifecycle, and counting them here would call a master-cut failure
    // partial because some other cut had rendered.
    const landedIdx = (d.exports ?? [])
        .filter((e) => !(e?.cutKey ?? ""))
        .map((e) => e?.index)
        .filter((i): i is number => typeof i === "number");
    if (landedIdx.length === 0) return null;

    const expected = expectedExportCount(d);
    // ⚠️ Counted against the PLAN, so a file at an index the plan never asked
    // for counts for nothing — the same stance exports_partial.go takes when it
    // refuses an unplanned index outright, and for the same reason: a file
    // nobody planned says nothing about what is missing.
    const have = new Set(landedIdx.filter((i) => i >= 0 && i < expected));
    const landed = have.size;
    // Nothing short of the plan: this is a plain failure, not a partial one.
    // A film or a still lands here whenever a previous export's file is still
    // on the document, which is the common case and must not be reported as
    // slides that did not render.
    if (landed === 0 || landed >= expected) return null;

    const missing: number[] = [];
    for (let i = 0; i < expected; i++) if (!have.has(i)) missing.push(i + 1);

    const refundLine = "You have not been charged for the ones that failed.";
    const stated = d.renderError?.trim();
    if (stated) return { landed, expected, missing, line: `${stated} ${refundLine}` };

    // ⚠️ `.trim()` on the whole sentence, not on the last piece of it. Bound to
    // the second literal it trimmed nothing that needed trimming and left the
    // leading space of `which` in place, so every derived detail opened with a
    // space: " Slide 4 did not render. …".
    const which = missing.length > 0 ? `${slideWords(missing)} did not render. ` : "";
    const line = (
        `${which}${landed} of ${expected} ${landed === 1 ? "slide is" : "slides are"} ` +
        `ready — try the export again. ${refundLine}`
    ).trim();
    return { landed, expected, missing, line };
}

/** "Slide 4" / "Slides 4 and 5" / "Slides 4, 5 and 6" — how a person says it. */
function slideWords(n: number[]): string {
    if (n.length === 1) return `Slide ${n[0]}`;
    return `Slides ${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
}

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
        // ⚠️ FAILED WITH FILES ON IT is a real state, and a new one: a carousel
        // whose slides 4-6 died hands in the three that landed and is marked
        // failed. Drawn as a plain failure — which is what every surface did
        // before this branch — it says the export produced nothing, while
        // three finished slides sit on the post. The user then re-exports the
        // lot, or gives up on an export that half worked.
        const partial = partialExport(d);
        if (partial) {
            return {
                text: "Some slides failed",
                detail: partial.line,
                busy: false,
                bad: true,
            };
        }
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

/**
 * Which wall stands between the user and an EXPORT.
 *
 * ── Why this is not resolveDesignGate ─────────────────────────────────────
 * That one governs the brief panel, and the panel's expensive action is
 * WRITING, which is never free — several frontier-model calls carrying a whole
 * film. Standing its wallet warning down for a photo design would drop the
 * pre-emptive warning from the one capability on the screen that does cost,
 * which is the standing rule read backwards.
 *
 * ── What changed ──────────────────────────────────────────────────────────
 * A still, and a carousel of stills, is a SCREENSHOT: the backend charges it
 * nothing and now answers 200 even on an empty wallet. A local
 * `tokenState === "exhausted"` therefore has nothing to say about it, and
 * reporting a wall there locks a user out of something the server would do
 * happily — the exact inverse of the failure the standing rule is about.
 *
 * ⚠️ A BACKEND REFUSAL STILL OUTRANKS THIS. If the server refuses, it knows
 * something we do not (a plan that never allowed this, a wallet that emptied
 * since the screen hydrated), and `cost > 0` is the only condition under which
 * it now sends `tokens_exhausted` at all.
 */
export function resolveExportGate(
    backendReason: string | null | undefined,
    tokenState: string | null | undefined,
    design?: DesignStatusFields | null
): DesignGate {
    if (isCheckedOut(design)) return "checked_out";
    if (backendReason) return resolveDesignGate(backendReason, tokenState, design);
    if (designExportIsFree(design)) return null;
    return resolveDesignGate(backendReason, tokenState, design);
}
