import {
    AUDIO_CODE_CLIPPING,
    AUDIO_CODE_MIX_INVERTED,
    AUDIO_WARNINGS_BLOCK_RENDER,
    audioFindings,
    audioNotice,
    audioWasChecked,
    hasAudioClipping,
    hasAudioWarnings,
    type DesignAudioFields,
} from "../design-audio";

/**
 * The real thing, as the backend stored it for design v21e-persist-mxfahgyx on
 * dev: a voiceover that clips 26 times and sits 2.5 LU UNDER the music bed it
 * is supposed to be heard over.
 */
const persist: DesignAudioFields = {
    audioCheckedAt: 1765271400000,
    audioFindings: [
        {
            code: AUDIO_CODE_CLIPPING,
            elementId: "vo",
            kind: "voice",
            file: "assets/voice/7d21fe46983b8e61.wav",
            message:
                "The voiceover “vo” distorts — it clips 26 times, first at 6.7s (true peak 0.1 dBTP, -15.3 LUFS). Re-record it quieter or turn the clip down.",
            atS: 6.72,
            clips: 26,
            truePeakDbtp: 0.1,
            lufs: -15.3,
        },
        {
            code: AUDIO_CODE_MIX_INVERTED,
            elementId: "vo",
            kind: "voice",
            file: "assets/voice/7d21fe46983b8e61.wav",
            message:
                "The voiceover “vo” is quieter than the music under it (-15.3 LUFS against -12.8). Turn the music down under the words, or the voice up.",
            atS: 4.3,
            lufs: -15.3,
            againstElementId: "score",
            againstLufs: -12.8,
        },
    ],
};

describe("audioWasChecked", () => {
    /**
     * The distinction the whole surface rests on. A film the gate never
     * reached — because the verb service was not wired onto the function, or
     * because the preparation never settled — carries no findings, exactly
     * like a clean film. Without the timestamp the two are the same document,
     * and "we listened and it is fine" would be said about a film nobody
     * listened to.
     */
    it("tells a clean film from one that was never measured", () => {
        expect(audioWasChecked({ audioCheckedAt: 1765271400000 })).toBe(true);
        expect(audioWasChecked({ audioCheckedAt: 1765271400000, audioFindings: [] })).toBe(true);
        expect(audioWasChecked({})).toBe(false);
        expect(audioWasChecked(null)).toBe(false);
        expect(audioWasChecked(undefined)).toBe(false);
    });
});

describe("audioFindings", () => {
    it("keeps the findings in the order the backend ranked them", () => {
        const codes = audioFindings(persist).map((f) => f.code);
        expect(codes).toEqual([AUDIO_CODE_CLIPPING, AUDIO_CODE_MIX_INVERTED]);
    });

    it("is empty for a design that predates the gate", () => {
        expect(audioFindings({})).toEqual([]);
        expect(audioFindings(null)).toEqual([]);
    });

    /** The message is the whole payload for a person; an empty row says nothing. */
    it("drops findings with no message rather than rendering a blank row", () => {
        const got = audioFindings({
            audioCheckedAt: 1,
            audioFindings: [
                { code: AUDIO_CODE_CLIPPING, elementId: "a" },
                { code: AUDIO_CODE_CLIPPING, elementId: "b", message: "   " },
                { code: AUDIO_CODE_CLIPPING, elementId: "c", message: "Real." },
            ],
        });
        expect(got.map((f) => f.elementId)).toEqual(["c"]);
    });

    /**
     * The backend owns this vocabulary. A new kind of finding must reach the
     * user on the day the backend ships it, not on the day the app catches up
     * — so an unrecognised code is shown, not filtered out.
     */
    it("shows a code the app has never heard of", () => {
        const got = audioFindings({
            audioCheckedAt: 1,
            audioFindings: [{ code: "something_new", message: "The sibilance is harsh." }],
        });
        expect(got).toHaveLength(1);
        expect(got[0].message).toBe("The sibilance is harsh.");
    });
});

describe("hasAudioWarnings / hasAudioClipping", () => {
    it("reports both on the film that prompted this", () => {
        expect(hasAudioWarnings(persist)).toBe(true);
        expect(hasAudioClipping(persist)).toBe(true);
    });

    it("reports neither on a measured, clean film", () => {
        const clean: DesignAudioFields = { audioCheckedAt: 1765271400000, audioFindings: [] };
        expect(hasAudioWarnings(clean)).toBe(false);
        expect(hasAudioClipping(clean)).toBe(false);
    });

    it("separates a mix warning from a distorting track", () => {
        const mixOnly: DesignAudioFields = {
            audioCheckedAt: 1,
            audioFindings: [{ code: AUDIO_CODE_MIX_INVERTED, message: "Barely above the music." }],
        };
        expect(hasAudioWarnings(mixOnly)).toBe(true);
        expect(hasAudioClipping(mixOnly)).toBe(false);
    });
});

describe("audioNotice", () => {
    it("says nothing when there is nothing to say", () => {
        expect(audioNotice({ audioCheckedAt: 1, audioFindings: [] })).toBeNull();
        expect(audioNotice({})).toBeNull();
        expect(audioNotice(null)).toBeNull();
    });

    it("counts rather than summarises, and carries the backend's own sentences", () => {
        const notice = audioNotice(persist)!;
        expect(notice.title).toBe("2 things will sound wrong");
        expect(notice.lines).toHaveLength(2);
        // The numbers the verb measured reach the user verbatim — which track,
        // how many clips, the LUFS of each. This is what the strip is for.
        expect(notice.lines[0]).toContain("clips 26 times");
        expect(notice.lines[0]).toContain("-15.3 LUFS");
        expect(notice.lines[1]).toContain("-15.3 LUFS against -12.8");
    });

    it("uses the singular for one finding", () => {
        const notice = audioNotice({
            audioCheckedAt: 1,
            audioFindings: [{ code: AUDIO_CODE_CLIPPING, message: "It distorts." }],
        })!;
        expect(notice.title).toBe("One thing will sound wrong");
        expect(notice.lines).toEqual(["It distorts."]);
    });
});

/**
 * The decision, pinned. These are warnings: a user whose voiceover came from a
 * provider cannot re-record it from this screen, and the mix rule has a chosen
 * threshold in it. Blocking the render on either would mean a film the user
 * can see and hear and cannot have.
 *
 * If this ever flips, it should flip in a change that says so — not quietly,
 * inside a refactor.
 */
it("never blocks the render", () => {
    expect(AUDIO_WARNINGS_BLOCK_RENDER).toBe(false);
});
