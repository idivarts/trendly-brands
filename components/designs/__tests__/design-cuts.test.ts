import {
    MASTER_CUT_KEY,
    activeCutChip,
    cutCanvasLabel,
    cutChatNote,
    cutChips,
    cutCountLabel,
    cutEmptyReason,
    cutFallbackName,
    cutMedia,
    cutOfferSentence,
    cutPlanLine,
    cutStateWords,
    cutStatesByPlatform,
    cutsWorthShowing,
    missingCutPlans,
    shouldAskAboutCuts,
    type DesignCutsAnswer,
} from "../design-cuts";

/** A design with a post on three platforms and its three cuts, as GET returns it. */
const threeCuts: DesignCutsAnswer = {
    master: {
        name: "Master",
        src: "index.html",
        width: 1080,
        height: 1920,
        durationMs: 10000,
        state: "rendered",
        exports: 1,
    },
    cuts: [
        {
            key: "instagram",
            name: "Instagram Reels",
            src: "cuts/instagram.html",
            width: 1080,
            height: 1920,
            durationMs: 10000,
            platforms: ["instagram"],
            renderStatus: "rendered",
            state: "stale",
            exports: 1,
            checkWarnings: ["text near the safe band"],
        },
        {
            key: "youtube",
            src: "cuts/youtube.html",
            width: 1920,
            height: 1080,
            platforms: ["youtube"],
            state: "pending",
            exports: 0,
        },
        {
            key: "linkedin",
            name: "LinkedIn",
            src: "cuts/linkedin.html",
            platforms: ["linkedin", "linkedin_page"],
            state: "rendering",
            exports: 0,
        },
    ],
    offer: { offer: false, reason: "cuts_exist", plan: [] },
};

describe("cutStateWords", () => {
    it("names every state in the four-word lifecycle", () => {
        expect(cutStateWords("pending")).toEqual({ label: "No film yet", tone: "idle" });
        expect(cutStateWords("rendering")).toEqual({ label: "Rendering", tone: "busy" });
        expect(cutStateWords("rendered")).toEqual({ label: "Rendered", tone: "done" });
        expect(cutStateWords("failed")).toEqual({ label: "Render failed", tone: "bad" });
    });

    it("keeps 'rendered, then edited' distinct from both rendered and pending", () => {
        // The one state that does not exist elsewhere in the design statuses:
        // the file is real and it is not what the cut says any more.
        const stale = cutStateWords("stale");
        expect(stale.label).toBe("Rendered, then edited");
        expect(stale.tone).toBe("warn");
        expect(stale.label).not.toBe(cutStateWords("rendered").label);
    });

    it("reads an absent state as no film yet, not as an error", () => {
        // A cut created and never touched has no state on the wire.
        expect(cutStateWords(undefined).label).toBe("No film yet");
    });
});

describe("cutChips", () => {
    it("puts the master first and one chip per cut after it", () => {
        const chips = cutChips(threeCuts);
        expect(chips.map((c) => c.key)).toEqual([
            MASTER_CUT_KEY,
            "instagram",
            "youtube",
            "linkedin",
        ]);
        expect(chips[0].isMaster).toBe(true);
        expect(chips.slice(1).every((c) => !c.isMaster)).toBe(true);
    });

    it("draws the DERIVED state, not the stored renderStatus", () => {
        // instagram is stored "rendered" and derived "stale" — the stored field
        // cannot know about an edit made after the render.
        const ig = cutChips(threeCuts).find((c) => c.key === "instagram")!;
        expect(ig.state).toBe("stale");
        expect(ig.label).toBe("Rendered, then edited");
    });

    it("falls back to the stored status when the backend sent no derived one", () => {
        const chips = cutChips({
            cuts: [{ key: "tiktok", src: "cuts/tiktok.html", renderStatus: "failed" }],
        });
        expect(chips[1].state).toBe("failed");
    });

    it("names a cut from its platforms when it has no name", () => {
        const yt = cutChips(threeCuts).find((c) => c.key === "youtube")!;
        expect(yt.name).toBe("YouTube");
    });

    it("carries each cut's safe-zone warnings by name", () => {
        const ig = cutChips(threeCuts).find((c) => c.key === "instagram")!;
        expect(ig.warnings).toEqual(["text near the safe band"]);
    });

    it("drops blank warnings rather than drawing an empty line", () => {
        const chips = cutChips({
            cuts: [{ key: "tiktok", src: "a.html", checkWarnings: ["  ", "real one"] }],
        });
        expect(chips[1].warnings).toEqual(["real one"]);
    });

    it("always produces a master chip, even for a design with nothing in it", () => {
        const chips = cutChips(undefined);
        expect(chips).toHaveLength(1);
        expect(chips[0].key).toBe(MASTER_CUT_KEY);
        expect(chips[0].src).toBe("index.html");
        expect(chips[0].label).toBe("No film yet");
    });

    it("ignores an entry with no key — '' belongs to the master", () => {
        const chips = cutChips({ cuts: [{ key: "", src: "index.html" }] });
        expect(chips).toHaveLength(1);
    });
});

describe("activeCutChip", () => {
    const chips = cutChips(threeCuts);

    it("returns the chip asked for", () => {
        expect(activeCutChip(chips, "youtube").key).toBe("youtube");
    });

    it("falls back to the master when the cut was deleted under the screen", () => {
        // A cut dropped from the desktop, or in another tab, while this one has
        // it open. A canvas pointing at a cut that is gone draws nothing and
        // says nothing about why.
        expect(activeCutChip(chips, "tiktok").isMaster).toBe(true);
    });

    it("treats no selection as the master", () => {
        expect(activeCutChip(chips, null).key).toBe(MASTER_CUT_KEY);
    });
});

describe("cutsWorthShowing", () => {
    it("shows the row once a cut exists", () => {
        expect(cutsWorthShowing(threeCuts)).toBe(true);
    });

    it("shows the row when Export has something to offer", () => {
        expect(
            cutsWorthShowing({
                offer: { offer: true, plan: [{ key: "instagram", name: "IG", src: "a", width: 1, height: 1 }] },
            })
        ).toBe(true);
    });

    it("shows nothing for a single-platform post", () => {
        // Must behave exactly as it does today: no chips, no variation, no
        // second render.
        expect(
            cutsWorthShowing({
                master: { src: "index.html", state: "rendered" },
                offer: { offer: false, reason: "single_platform", plan: [{ key: "instagram", name: "Instagram", src: "a", width: 1080, height: 1920 }] },
            })
        ).toBe(false);
    });

    it("shows nothing for a design with no post", () => {
        expect(cutsWorthShowing({ offer: { offer: false, reason: "no_post" } })).toBe(false);
    });

    it("shows nothing before the answer has landed", () => {
        expect(cutsWorthShowing(null)).toBe(false);
    });
});

describe("shouldAskAboutCuts", () => {
    it("asks when there is a post, several platforms and no cuts", () => {
        expect(
            shouldAskAboutCuts({
                offer: {
                    offer: true,
                    plan: [
                        { key: "instagram", name: "Instagram", src: "a", width: 1080, height: 1920 },
                        { key: "youtube", name: "YouTube", src: "b", width: 1920, height: 1080 },
                    ],
                },
            })
        ).toBe(true);
    });

    it("never asks again once the cuts exist", () => {
        expect(shouldAskAboutCuts(threeCuts)).toBe(false);
    });

    it("does not ask when every planned cut is already there", () => {
        // The offer flag and the plan can disagree for one poll after a create.
        expect(
            shouldAskAboutCuts({
                offer: {
                    offer: true,
                    plan: [{ key: "instagram", name: "Instagram", src: "a", width: 1, height: 1, exists: true }],
                },
            })
        ).toBe(false);
    });

    it("does not ask for a standalone design", () => {
        expect(shouldAskAboutCuts({ offer: { offer: false, reason: "no_post" } })).toBe(false);
    });
});

describe("missingCutPlans", () => {
    it("is what Create the cuts would actually write", () => {
        const missing = missingCutPlans({
            offer: {
                offer: false,
                reason: "cuts_exist",
                plan: [
                    { key: "instagram", name: "Instagram", src: "a", width: 1, height: 1, exists: true },
                    { key: "tiktok", name: "TikTok", src: "b", width: 1, height: 1 },
                ],
            },
        });
        expect(missing.map((p) => p.key)).toEqual(["tiktok"]);
    });
});

describe("cutPlanLine and cutOfferSentence", () => {
    it("names the platform, the canvas and the safe area", () => {
        expect(
            cutPlanLine({
                key: "instagram",
                name: "Instagram Reels",
                src: "cuts/instagram.html",
                width: 1080,
                height: 1920,
                safeZone: "reels",
            })
        ).toBe("Instagram Reels · 1080×1920 · reels safe area");
    });

    it("leaves out a canvas nobody has read", () => {
        expect(cutPlanLine({ key: "x", name: "X", src: "a", width: 0, height: 0 })).toBe("X");
    });

    it("lists the destinations the way a person says them", () => {
        const plan = [
            { key: "instagram", name: "Instagram", src: "a", width: 1, height: 1 },
            { key: "tiktok", name: "TikTok", src: "b", width: 1, height: 1 },
            { key: "youtube", name: "YouTube", src: "c", width: 1, height: 1 },
        ];
        expect(cutOfferSentence(plan)).toBe("Instagram, TikTok and YouTube");
        expect(cutOfferSentence(plan.slice(0, 1))).toBe("Instagram");
        expect(cutOfferSentence([])).toBe("");
    });
});

describe("cutCountLabel", () => {
    it("counts the cuts a row should mark", () => {
        expect(cutCountLabel([{ key: "a" }, { key: "b" }])).toBe("2 cuts");
        expect(cutCountLabel([{ key: "a" }])).toBe("1 cut");
    });

    it("says nothing for a design with no cuts", () => {
        expect(cutCountLabel([])).toBe("");
        expect(cutCountLabel(undefined)).toBe("");
    });

    it("does not count an entry with no key", () => {
        expect(cutCountLabel([{ key: "" }, { key: "a" }])).toBe("1 cut");
    });
});

describe("cutMedia", () => {
    const chips = cutChips(threeCuts);
    const ig = chips.find((c) => c.key === "instagram")!;
    const master = chips[0];

    it("draws a cut's own film, not the design's", () => {
        const media = cutMedia(ig, [
            { index: 0, type: "video", url: "master.mp4" },
            { index: 0, cutKey: "instagram", type: "video", url: "ig.mp4", posterUrl: "ig.png" },
        ]);
        expect(media).toEqual({ kind: "film", url: "ig.mp4", posterUrl: "ig.png" });
    });

    it("reads an absent cutKey as the master's", () => {
        const media = cutMedia(master, [{ index: 0, type: "video", url: "master.mp4" }]);
        expect(media).toEqual({ kind: "film", url: "master.mp4", posterUrl: undefined });
    });

    it("draws a carousel's slides in publish order, not finish order", () => {
        // Appended as renders land: a retried slide lands after its successors.
        const media = cutMedia(ig, [
            { index: 2, cutKey: "instagram", type: "image", url: "c.png" },
            { index: 0, cutKey: "instagram", type: "image", url: "a.png" },
            { index: 1, cutKey: "instagram", type: "video", url: "b.mp4" },
        ]);
        expect(media).toEqual({ kind: "slides", urls: ["a.png", "b.mp4", "c.png"] });
    });

    it("falls back to the snapshotted frame when nothing is rendered", () => {
        expect(cutMedia({ ...ig, thumbUrl: "frame.png" }, [])).toEqual({
            kind: "frame",
            url: "frame.png",
        });
    });

    it("says WHY there is nothing rather than drawing an empty box", () => {
        const media = cutMedia({ ...ig, thumbUrl: undefined, state: "rendering" }, []);
        expect(media.kind).toBe("none");
        expect(media.kind === "none" && media.reason).toContain("rendering");
    });

    it("ignores an export entry with no url", () => {
        const media = cutMedia({ ...ig, thumbUrl: undefined }, [
            { index: 0, cutKey: "instagram", type: "video", url: "" },
        ]);
        expect(media.kind).toBe("none");
    });

    it("draws a single image export as a frame, never as a film", () => {
        // A <video> pointed at a PNG decodes to nothing at all.
        expect(cutMedia(ig, [{ index: 0, cutKey: "instagram", type: "image", url: "still.png" }])).toEqual({
            kind: "frame",
            url: "still.png",
        });
    });
});

describe("cutEmptyReason", () => {
    const base = cutChips(threeCuts)[1];

    it("sends a pending cut to the desktop, because Export HERE renders the master", () => {
        // ⚠️ This used to assert "Export renders every cut", which read
        // perfectly and was false. The backend's render endpoint takes
        // {force, quality} and renders the design's own index.html — there is
        // no cut parameter — so a user who pressed Export here would have
        // watched the master render and been left wondering why four chips
        // still said "No film yet".
        const reason = cutEmptyReason({ ...base, state: "pending" });
        expect(reason).toContain("Trendly Studio");
        expect(reason).toContain("Export here renders the master");
        expect(reason).not.toContain("Export renders every cut");
    });

    it("offers the next step on a failure rather than only naming it", () => {
        expect(cutEmptyReason({ ...base, state: "failed" })).toContain("Export it again");
    });

    it("promises nothing this studio cannot do", () => {
        // A blanket guard: no empty-cut sentence may claim that pressing
        // Export on the web produces that cut's film.
        for (const state of ["pending", "rendering", "failed", "stale"] as const) {
            const reason = cutEmptyReason({ ...base, state });
            expect(reason).not.toMatch(/Export renders (every|all|each)/i);
        }
    });
});

describe("cutCanvasLabel", () => {
    it("says the canvas and the length", () => {
        expect(cutCanvasLabel(cutChips(threeCuts)[0])).toBe("1080×1920 · 10s");
    });

    it("says nothing about a canvas nobody has read", () => {
        expect(cutCanvasLabel(cutChips(threeCuts).find((c) => c.key === "linkedin"))).toBe("");
    });
});

describe("cutChatNote", () => {
    it("tells the user how to aim an edit at the open cut", () => {
        const note = cutChatNote(cutChips(threeCuts).find((c) => c.key === "instagram"));
        expect(note).toContain("Instagram Reels");
        expect(note).toContain("cuts/instagram.html");
    });

    it("says nothing on the master, where a change already lands", () => {
        expect(cutChatNote(cutChips(threeCuts)[0])).toBe("");
    });
});

describe("cutFallbackName", () => {
    it("joins the destinations a cut serves", () => {
        expect(cutFallbackName("linkedin", ["linkedin", "linkedin_page"])).toBe(
            "LinkedIn + LinkedIn Page"
        );
    });

    it("falls back to the key's own platform label", () => {
        expect(cutFallbackName("instagram", [])).toBe("Instagram");
    });

    it("returns a platform this build does not know rather than nothing", () => {
        // PlanDesignCuts keeps an unknown platform deliberately: a destination
        // with no cut and no explanation is worse than a cut somebody reframes.
        expect(cutFallbackName("threads", [])).toBe("threads");
    });
});

// ─── What the content page's publish gate asks ────────────────────────────────
// A cut's film lands on its platform's variation attachments, so that
// destination's readiness is a question about the CUT — and the content page
// has no other way to learn it.

describe("cutStatesByPlatform", () => {
    it("keys every cut's DERIVED state by platform", () => {
        const byPlatform = cutStatesByPlatform(threeCuts);
        expect(byPlatform.instagram).toBe("stale");
        expect(byPlatform.youtube).toBe("pending");
    });

    it("answers for every platform a cut declares, not just its key", () => {
        // A personal LinkedIn and a LinkedIn page genuinely share one layout,
        // and a gate keyed on the cut's key alone lets the second one through.
        const byPlatform = cutStatesByPlatform(threeCuts);
        expect(byPlatform.linkedin).toBe("rendering");
        expect(byPlatform.linkedin_page).toBe("rendering");
    });

    it("draws the derived state over the stored one", () => {
        // Instagram's stored renderStatus is "rendered"; it is stale, and only
        // the derived field knows.
        expect(cutStatesByPlatform(threeCuts).instagram).not.toBe("rendered");
    });

    it("falls back to the key, then to pending, for a cut that says less", () => {
        const sparse = cutStatesByPlatform({ cuts: [{ key: "twitter", src: "cuts/twitter.html" }] });
        expect(sparse.twitter).toBe("pending");
        const stored = cutStatesByPlatform({
            cuts: [{ key: "twitter", src: "cuts/twitter.html", renderStatus: "failed" }],
        });
        expect(stored.twitter).toBe("failed");
    });

    it("is empty for a design with no cuts, and for no answer at all", () => {
        expect(cutStatesByPlatform({ cuts: [] })).toEqual({});
        expect(cutStatesByPlatform(null)).toEqual({});
        expect(cutStatesByPlatform(undefined)).toEqual({});
    });

    it("skips the master, which is not a cut", () => {
        expect(cutStatesByPlatform({ cuts: [{ key: "", src: "index.html", state: "stale" }] })).toEqual(
            {}
        );
    });

    it("calls a platform stale when ANY cut serving it is", () => {
        // The question is "would publishing now ship a film the design has
        // moved off", and one stale cut is enough for that to be yes.
        const both = cutStatesByPlatform({
            cuts: [
                { key: "a", src: "cuts/a.html", platforms: ["instagram"], state: "rendered" },
                { key: "b", src: "cuts/b.html", platforms: ["instagram"], state: "stale" },
            ],
        });
        expect(both.instagram).toBe("stale");
        const reversed = cutStatesByPlatform({
            cuts: [
                { key: "b", src: "cuts/b.html", platforms: ["instagram"], state: "stale" },
                { key: "a", src: "cuts/a.html", platforms: ["instagram"], state: "rendered" },
            ],
        });
        expect(reversed.instagram).toBe("stale");
    });
});
