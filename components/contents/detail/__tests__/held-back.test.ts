import { HELD_BACK_REASON, isHeldBack } from "../publish-readiness";

// The backend and this file hold the same sentence on either side of a language
// boundary. If they drift, a destination the user is waiting on silently
// disappears from the publish panel — which is exactly what used to happen when
// every "skipped" row was dropped as noise.
describe("a held-back destination is not noise", () => {
    it("is kept, where an untargeted platform is not", () => {
        expect(isHeldBack({ status: "skipped", error: HELD_BACK_REASON })).toBe(true);
        expect(
            isHeldBack({ status: "skipped", error: "platform not targeted by this content" })
        ).toBe(false);
    });

    it("needs both the status and the reason", () => {
        expect(isHeldBack({ status: "published", error: HELD_BACK_REASON })).toBe(false);
        expect(isHeldBack({ status: "skipped" })).toBe(false);
        expect(isHeldBack({})).toBe(false);
    });

    it("matches the backend's constant exactly", () => {
        // Kept as a literal on purpose: a test that imported the value from
        // the same module it is checking would pass however far it drifted
        // from Go's PubSkipHeldBack.
        expect(HELD_BACK_REASON).toBe("held back from an earlier publish, not posted yet");
    });
});
