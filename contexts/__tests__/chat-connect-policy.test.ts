import {
    ConnectState,
    MAX_TRANSIENT_ATTEMPTS,
    NO_CHAT_LEGACY_MESSAGE,
    NO_CHAT_REASON,
    decideConnect,
    isNoChatRefusal,
} from "../chat-connect-policy";

const base = (over: Partial<ConnectState> = {}): ConnectState => ({
    uid: "mgr-1",
    token: "",
    refusedUid: null,
    attempts: 0,
    hasInFlight: false,
    ...over,
});

describe("isNoChatRefusal", () => {
    it("recognises the reason code", () => {
        expect(isNoChatRefusal({ status: 400, data: { reason: NO_CHAT_REASON } })).toBe(true);
    });

    it("still recognises the legacy message, for a new bundle against an old backend", () => {
        // An OTA reaches devices instantly; the backend that sends `reason`
        // may not be deployed yet. Without this the storm comes straight back
        // in that window.
        expect(isNoChatRefusal({ status: 400, data: { message: NO_CHAT_LEGACY_MESSAGE } })).toBe(true);
    });

    it("does not treat a 5xx as permanent", () => {
        expect(isNoChatRefusal({ status: 500, data: { message: "boom" } })).toBe(false);
    });

    it("does not treat a different 400 as permanent", () => {
        // "User not found" is the other 400 this endpoint returns, and it is
        // not the no-chat gate.
        expect(isNoChatRefusal({ status: 400, data: { message: "User not found" } })).toBe(false);
    });

    it("survives the shapes a thrown non-HttpError takes", () => {
        expect(isNoChatRefusal(null)).toBe(false);
        expect(isNoChatRefusal(undefined)).toBe(false);
        expect(isNoChatRefusal(new Error("network request failed"))).toBe(false);
        expect(isNoChatRefusal({ message: "No token provided" })).toBe(false);
        expect(isNoChatRefusal({ status: 400 })).toBe(false);
        expect(isNoChatRefusal({ status: 400, data: null })).toBe(false);
    });
});

describe("decideConnect", () => {
    it("requests when nothing stands in the way", () => {
        expect(decideConnect(base())).toEqual({ action: "request" });
    });

    it("hands back a token it already holds", () => {
        expect(decideConnect(base({ token: "tok" }))).toEqual({ action: "use_token" });
    });

    it("does nothing before an account resolves", () => {
        expect(decideConnect(base({ uid: undefined }))).toEqual({ action: "skip", because: "no_uid" });
    });

    it("never asks twice for an account the backend refused", () => {
        // THE REGRESSION. Before the fix this returned "request" forever, and
        // every caller — the mount effect, the messages screen's focus retry,
        // each Firestore snapshot of managers/<uid> — produced another 1.3s
        // call that was always going to be refused.
        expect(decideConnect(base({ refusedUid: "mgr-1" }))).toEqual({
            action: "skip",
            because: "refused",
        });
    });

    it("still asks when a DIFFERENT account was the one refused", () => {
        // Signing out of a chat-less account and into one with channels must
        // not inherit the refusal.
        expect(decideConnect(base({ uid: "mgr-2", refusedUid: "mgr-1" }))).toEqual({
            action: "request",
        });
    });

    it("caps transient failures", () => {
        for (let n = 0; n < MAX_TRANSIENT_ATTEMPTS; n++) {
            expect(decideConnect(base({ attempts: n }))).toEqual({ action: "request" });
        }
        expect(decideConnect(base({ attempts: MAX_TRANSIENT_ATTEMPTS }))).toEqual({
            action: "skip",
            because: "exhausted",
        });
    });

    describe("the attempt budget belongs to one account", () => {
        it("spends down for the account it was recorded against", () => {
            expect(
                decideConnect(base({ attempts: MAX_TRANSIENT_ATTEMPTS, attemptsUid: "mgr-1" }))
            ).toEqual({ action: "skip", because: "exhausted" });
        });

        it("does not refuse a DIFFERENT account on the previous one's budget", () => {
            // Sign out after three network failures, sign in as someone else:
            // they must still be asked once.
            expect(
                decideConnect(
                    base({ uid: "mgr-2", attempts: MAX_TRANSIENT_ATTEMPTS, attemptsUid: "mgr-1" })
                )
            ).toEqual({ action: "request" });
        });

        it("treats an unset owner as the current account, for a caller that tracks it itself", () => {
            expect(
                decideConnect(base({ attempts: MAX_TRANSIENT_ATTEMPTS }))
            ).toEqual({ action: "skip", because: "exhausted" });
        });
    });

    it("joins a request already on the wire instead of making a second", () => {
        // `token` cannot carry this: it is React state, so every caller in the
        // same tick reads "" and all of them would fire.
        expect(decideConnect(base({ hasInFlight: true }))).toEqual({ action: "join_in_flight" });
    });

    it("prefers a held token over joining an in-flight request", () => {
        expect(decideConnect(base({ token: "tok", hasInFlight: true }))).toEqual({
            action: "use_token",
        });
    });

    describe("force", () => {
        it("clears a refusal, because the action that forces created the channel", () => {
            expect(decideConnect(base({ refusedUid: "mgr-1", force: true }))).toEqual({
                action: "request",
            });
        });

        it("clears an exhausted budget", () => {
            expect(decideConnect(base({ attempts: 99, force: true }))).toEqual({ action: "request" });
        });

        it("does NOT bypass an in-flight request — that would be a second call", () => {
            expect(decideConnect(base({ refusedUid: "mgr-1", force: true, hasInFlight: true }))).toEqual({
                action: "join_in_flight",
            });
        });

        it("does NOT re-request when a token is already held", () => {
            expect(decideConnect(base({ token: "tok", force: true }))).toEqual({ action: "use_token" });
        });

        it("does not conjure an account", () => {
            expect(decideConnect(base({ uid: undefined, force: true }))).toEqual({
                action: "skip",
                because: "no_uid",
            });
        });
    });

    it("bounds a chat-less account to ONE call per mount, however many callers ask", () => {
        // The end-to-end property the storm violated. One refusal, then every
        // subsequent ask is free.
        let refusedUid: string | null = null;
        let requests = 0;
        const ask = () => {
            const d = decideConnect(base({ refusedUid }));
            if (d.action === "request") {
                requests++;
                refusedUid = "mgr-1"; // the backend's answer
            }
            return d;
        };
        for (let i = 0; i < 50; i++) ask();
        expect(requests).toBe(1);
    });
});
