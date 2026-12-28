/**
 * When may the app ask POST /api/v2/chat/connect, and when must it stop?
 *
 * ── Why this is a module and not inline in the provider ─────────────────────
 * This repo has jest but no React Native renderer, so a rule that lives inside
 * a provider cannot be tested. The rule here is the one that failed in
 * production, so it is worth locking in: see
 * `contexts/__tests__/chat-connect-policy.test.ts`.
 *
 * ── The failure this encodes ────────────────────────────────────────────────
 * /chat/connect refuses with 400 unless the account's `isChatConnected` is
 * already true, and the backend sets that flag exactly once, when the account
 * first gets a channel — it is a Stream Chat billing control. So for an
 * account with no channels the refusal is both CORRECT and PERMANENT. On dev
 * that is 301 of 310 managers and 6,400 of 6,492 users.
 *
 * The provider used to treat it as an ordinary failure, with no in-flight
 * guard and an effect keyed on an object the auth context rebuilt on every
 * Firestore snapshot. Measured against dev: 7,619 calls in 102 minutes, peak
 * 323/min, ~45 for a single load of a page that has nothing to do with chat.
 */

/**
 * How many times a TRANSIENT failure — a network drop, a 5xx, a stored token
 * Stream rejects — may be retried for one account. A permanent refusal is not
 * counted here; it stops on the first answer.
 */
export const MAX_TRANSIENT_ATTEMPTS = 3;

/** The backend's machine-readable "this account has no chat" reason. */
export const NO_CHAT_REASON = "no_chat";

/** The pre-`reason` wording, still sent, and still the only signal from an older backend. */
export const NO_CHAT_LEGACY_MESSAGE = "Chat not connected";

/**
 * Is this failure the backend's permanent "you have no chat" answer?
 *
 * `reason` is preferred, but the message is still accepted: an OTA bundle can
 * reach a device before the backend that sends `reason` is deployed, and this
 * must not regress to retrying in that window.
 */
export const isNoChatRefusal = (error: unknown): boolean => {
    const e = error as
        | { status?: number; data?: { reason?: string; message?: string } | null }
        | null
        | undefined;
    if (!e || e.status !== 400) return false;
    const data = e.data;
    if (!data) return false;
    return data.reason === NO_CHAT_REASON || data.message === NO_CHAT_LEGACY_MESSAGE;
};

export type ConnectState = {
    /** The signed-in account, or undefined before one resolves. */
    uid?: string;
    /** A live Stream token, when one is already held. */
    token: string;
    /** The uid the backend has refused, if any. */
    refusedUid: string | null;
    /** Transient failures so far, for the account named by `attemptsUid`. */
    attempts: number;
    /**
     * Which account `attempts` counts for. A budget belongs to one account:
     * three network failures for a manager who then signs out must not refuse
     * the next manager before they have been asked once.
     */
    attemptsUid?: string | null;
    /** Whether a request is already on the wire. */
    hasInFlight: boolean;
    /** Set by an explicit action that just created a channel. */
    force?: boolean;
};

export type ConnectDecision =
    /** No account yet — nothing to connect. */
    | { action: "skip"; because: "no_uid" }
    /** Already connected; hand back the token held. */
    | { action: "use_token" }
    /** The backend refused this account and will refuse again. */
    | { action: "skip"; because: "refused" }
    /** Out of transient budget. */
    | { action: "skip"; because: "exhausted" }
    /** A request is already on the wire; await that one. */
    | { action: "join_in_flight" }
    /** Go. */
    | { action: "request" };

/**
 * The single decision point. `force` clears a cached refusal and the attempt
 * budget BEFORE the checks, because the action that forces is the action that
 * makes the earlier answer stale.
 */
export const decideConnect = (state: ConnectState): ConnectDecision => {
    if (!state.uid) return { action: "skip", because: "no_uid" };
    if (state.token) return { action: "use_token" };

    const refusedUid = state.force ? null : state.refusedUid;
    // A budget recorded against another account does not apply here. Callers
    // also reset their own counter on a change of account; this makes the
    // decision right even if they have not yet.
    const ownBudget =
        state.attemptsUid === undefined || state.attemptsUid === state.uid;
    const attempts = state.force || !ownBudget ? 0 : state.attempts;

    if (refusedUid === state.uid) return { action: "skip", because: "refused" };
    if (attempts >= MAX_TRANSIENT_ATTEMPTS) return { action: "skip", because: "exhausted" };
    if (state.hasInFlight) return { action: "join_in_flight" };
    return { action: "request" };
};
