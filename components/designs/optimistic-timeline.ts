/**
 * Showing a timeline edit before the server has agreed to it.
 *
 * ── The defect this exists for ────────────────────────────────────────────
 * Every mutation on this screen goes through one `act()`: POST, await,
 * reload, re-render. For the whole of that round trip — which is a request,
 * a Firestore write, a re-parse of the film and a second request — the
 * timeline renders the PREVIOUS server state. So a user drags a clip, lets
 * go, and watches it snap back to where it was; a second or two later it
 * moves to where they put it. The only reading available to them is that the
 * drag failed and then something else happened.
 *
 * The fix is not a spinner over the timeline. It is to treat the user's
 * intent as state: draw the clip where they put it IMMEDIATELY, mark it as
 * not yet agreed, and either keep it (the reload brings the same thing back)
 * or move it back (visibly, so the revert is information rather than a
 * second glitch).
 *
 * ── Why a pure module ─────────────────────────────────────────────────────
 * This repo has jest but no React Native renderer, so a rule that lives
 * inside a component cannot be tested at all. The rule here — what the
 * timeline should DRAW given what the server last said and what the user has
 * since asked for — is the whole of the feature, and it is ordinary data in,
 * data out. See the sibling modules (timeline-drag, selection, studio-layout)
 * for the same split.
 */
import type { DesignClip } from "./studio-layout";

/**
 * One edit the user has made and the server has not yet confirmed.
 *
 * `id` is the caller's handle for retiring it. It is NOT the element id: two
 * edits to the same clip can be in flight at once (a drag, then a trim before
 * the first settles) and retiring the first must not retire the second.
 */
export type PendingOpInput =
    | { kind: "retime"; elementId: string; startMs: number; durationMs: number }
    | { kind: "delete"; elementId: string };

/**
 * ⚠️ An intersection, not `Omit<PendingOp, "id">`. `Omit` over a UNION keeps
 * only the keys every member shares, so the omitted form of this type would
 * have been `{ kind; elementId }` and a caller passing `startMs` would be
 * told it does not exist. Declaring the variants without the id and adding
 * it is the form that survives both directions.
 */
export type PendingOp = PendingOpInput & { id: number };

export interface OptimisticTimeline {
    /** What to draw. */
    clips: DesignClip[];
    /**
     * Element ids with an unsettled edit — drawn as pending.
     *
     * Read-only: the empty case is a shared frozen instance, so a caller
     * that added to it would mark a clip pending on every timeline at once.
     */
    pending: ReadonlySet<string>;
}

/**
 * Apply the unsettled edits to the server's clips, in the order they were
 * made.
 *
 * ⚠️ In order, and that is load-bearing. Drag a clip to 2s, then to 5s before
 * the first settles: applying them as a set, or newest-first, draws it at 2s
 * — the position the user has already moved on from. Last write wins only if
 * the writes are applied in sequence.
 */
export function applyPending(serverClips: DesignClip[], ops: PendingOp[]): OptimisticTimeline {
    if (ops.length === 0) {
        // The common case by far, and a new array every render would make
        // every memo below this one miss. Hand back the same reference.
        //
        // ⚠️ A FRESH set, unlike the clips, which are handed back by
        // reference. Sharing one empty instance was the first attempt and
        // `Object.freeze` does not make it safe: a Set keeps its contents in
        // internal slots rather than own properties, so freezing it is a
        // no-op and `.add` still works. A shared instance plus one stray
        // `add` would mark a clip pending on every timeline for the rest of
        // the session. This runs inside a useMemo, so the allocation happens
        // when the clips change and not on every render.
        return { clips: serverClips, pending: new Set() };
    }

    const pending = new Set<string>();
    let clips = serverClips;

    for (const op of ops) {
        switch (op.kind) {
            case "delete":
                // ⚠️ Only mark it pending if it was actually there. A delete
                // whose reload has already landed would otherwise leave the
                // id in `pending` for ever, and nothing on screen to carry
                // the state — a leak that shows up as the NEXT clip to take
                // that id being drawn as busy.
                if (clips.some((c) => c.elementId === op.elementId)) {
                    pending.add(op.elementId);
                }
                clips = clips.filter((c) => c.elementId !== op.elementId);
                break;
            case "retime":
                clips = clips.map((c) => {
                    if (c.elementId !== op.elementId) return c;
                    pending.add(op.elementId);
                    return { ...c, startMs: op.startMs, durationMs: op.durationMs };
                });
                break;
        }
    }

    // Same order the server uses — by row, then by time — so a clip dragged
    // past another one lands in the right place in the list rather than
    // keeping its old index and drawing out of sequence.
    const sorted = [...clips].sort(
        (a, b) => a.trackIndex - b.trackIndex || a.startMs - b.startMs
    );
    return { clips: sorted, pending };
}

/**
 * Whether the server's answer has caught up with an edit, so the edit can be
 * retired without the clip flickering back to its old place.
 *
 * ── Why settling is not just "the request returned" ───────────────────────
 * `act()` reloads AFTER the POST resolves, so there is a window where the
 * request has succeeded and the clips in hand are still the old ones.
 * Retiring the op on the response drops the optimistic position into that
 * window and the clip jumps back, then forward again — the exact flicker
 * this module exists to remove. So an op is retired when the SERVER'S OWN
 * clips agree with it, which is a question about data and therefore here.
 */
export function isSettled(serverClips: DesignClip[], op: PendingOp): boolean {
    const found = serverClips.find((c) => c.elementId === op.elementId);
    switch (op.kind) {
        case "delete":
            return !found;
        case "retime":
            // Exact equality: both sides are integer milliseconds, and the
            // backend echoes what it stored rather than recomputing it.
            return (
                !!found && found.startMs === op.startMs && found.durationMs === op.durationMs
            );
    }
}

/**
 * Drop every op the server has caught up with.
 *
 * Called with each reload's clips. Ops the server has NOT caught up with stay
 * — a backend that clamped a drag into a legal window disagrees with the
 * optimistic position for ever, so callers retire an op on failure and on a
 * timeout as well; this only handles the happy path.
 */
export function retireSettled(serverClips: DesignClip[], ops: PendingOp[]): PendingOp[] {
    if (ops.length === 0) return ops;
    const left = ops.filter((op) => !isSettled(serverClips, op));
    return left.length === ops.length ? ops : left;
}
