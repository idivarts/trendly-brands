import {
    checkedOutLine,
    designAspect,
    designExportIsFree,
    designFormatLabel,
    designStatus,
    expectedExportCount,
    exportCostWord,
    hasBeenSeen,
    isAuthoring,
    isCheckedOut,
    isRendering,
    MAX_CAROUSEL_SLIDES,
    partialExport,
    resolveDesignGate,
    resolveExportGate,
} from "../design-status";

const vertical = { width: 1080, height: 1920, fps: 30 };

describe("designStatus", () => {
    it("reports writing while the project is being authored", () => {
        expect(designStatus({ authorStatus: "writing" }).busy).toBe(true);
        expect(designStatus({ authorStatus: "queued" }).busy).toBe(true);
    });

    it("surfaces the author's own error rather than a generic one", () => {
        const s = designStatus({
            authorStatus: "failed",
            authorError: "index.html is missing a root composition.",
        });
        expect(s.bad).toBe(true);
        expect(s.detail).toBe("index.html is missing a root composition.");
    });

    /**
     * The case that made this a module. A design that was rendered, then
     * rewritten unsuccessfully, carries renderStatus "done" AND authorStatus
     * "failed". Ranking the render first would show "Ready" over a write the
     * user just watched fail, and they would render the OLD project believing
     * it was their new one.
     */
    it("ranks a failed rewrite above a stale successful render", () => {
        const s = designStatus({
            authorStatus: "failed",
            authorError: "The model returned no files.",
            renderStatus: "done",
            renderUrl: "https://cdn.example/old.mp4",
        });
        expect(s.text).toBe("Writing failed");
        expect(s.bad).toBe(true);
    });

    it("ranks writing above rendering, since a design being written has nothing to render", () => {
        const s = designStatus({ authorStatus: "writing", renderStatus: "rendering" });
        expect(s.text).toBe("Writing…");
    });

    // The backend writes a refused film again rather than handing the user an
    // error. Two identical "Writing…" lines in a row read as a stall, and then
    // a version the user never asked for appears.
    it("says a rewrite is a fix, not a slow first pass", () => {
        const first = designStatus({ authorStatus: "writing", authorAttempt: 1 });
        expect(first.text).toBe("Writing…");

        const rewrite = designStatus({ authorStatus: "writing", authorAttempt: 2 });
        expect(rewrite.text).toBe("Fixing…");
        expect(rewrite.busy).toBe(true);
        // Being fixed is not being broken: a red row would have the user
        // abandon a design that is on its way to working.
        expect(rewrite.bad).toBe(false);
    });

    // Every design written before the rewrite existed has no attempt at all.
    it("reads a missing attempt as the first pass", () => {
        expect(designStatus({ authorStatus: "writing" }).text).toBe("Writing…");
        expect(designStatus({ authorStatus: "queued", authorAttempt: 3 }).text).toBe("Fixing…");
    });

    it("distinguishes an empty design from a written, unrendered one", () => {
        expect(designStatus({}).text).toBe("Empty");
        expect(designStatus({ projectPrefix: "design-projects/b/d" }).text).toBe("Not rendered");
    });

    it("says nothing at all for a design that has not loaded", () => {
        expect(designStatus(null).text).toBe("");
        expect(designStatus(undefined).busy).toBe(false);
    });

    it("falls back to a sentence when a failure carries no reason", () => {
        expect(designStatus({ renderStatus: "failed" }).detail).toBe("The render failed.");
    });
});

describe("isAuthoring / isRendering", () => {
    it("treat queued as in flight, because the user is already waiting", () => {
        expect(isAuthoring({ authorStatus: "queued" })).toBe(true);
        expect(isRendering({ renderStatus: "queued" })).toBe(true);
    });

    it("treat done and failed as settled", () => {
        expect(isAuthoring({ authorStatus: "done" })).toBe(false);
        expect(isRendering({ renderStatus: "failed" })).toBe(false);
    });

    it("tolerate a missing design", () => {
        expect(isAuthoring(null)).toBe(false);
        expect(isRendering(undefined)).toBe(false);
    });
});

describe("designFormatLabel", () => {
    it("includes the duration once it is known", () => {
        expect(designFormatLabel({ format: vertical, durationMs: 10000 })).toBe("10s · 1080×1920");
    });

    it("omits the duration before the project has been written", () => {
        expect(designFormatLabel({ format: vertical })).toBe("1080×1920");
    });

    it("says nothing when the canvas is unknown", () => {
        expect(designFormatLabel({})).toBe("");
        expect(designFormatLabel(null)).toBe("");
    });
});

describe("designAspect", () => {
    it("defaults to vertical video rather than zero, which would collapse the stage", () => {
        expect(designAspect(null)).toBeCloseTo(9 / 16);
        expect(designAspect({ format: { width: 0, height: 0, fps: 30 } })).toBeCloseTo(9 / 16);
    });

    it("uses the real canvas when it has one", () => {
        expect(designAspect({ format: { width: 1920, height: 1080, fps: 30 } })).toBeCloseTo(16 / 9);
    });
});

describe("resolveDesignGate", () => {
    it("pre-empts a press when the wallet is already empty", () => {
        expect(resolveDesignGate(null, "exhausted")).toBe("tokens_exhausted");
    });

    it("lets a healthy wallet through", () => {
        expect(resolveDesignGate(null, "healthy")).toBeNull();
        expect(resolveDesignGate(null, "low")).toBeNull();
        expect(resolveDesignGate(null, "critical")).toBeNull();
    });

    /**
     * The backend knows things the wallet read does not: a plan that never
     * allowed rendering reports a reason while the wallet looks fine. Reading
     * only the wallet would show a working button that always 402s.
     */
    it("takes the backend's reason over a healthy local wallet", () => {
        expect(resolveDesignGate("plan_locked", "healthy")).toBe("plan_locked");
        expect(resolveDesignGate("some_future_reason", "healthy")).toBe("plan_locked");
    });

    it("keeps tokens_exhausted distinct, since a top-up fixes it and an upgrade need not", () => {
        expect(resolveDesignGate("tokens_exhausted", "healthy")).toBe("tokens_exhausted");
    });
});

describe("preview state", () => {
    const written = { projectPrefix: "design-projects/b/d" };

    it("reports previewing while frames are being captured", () => {
        expect(designStatus({ ...written, previewStatus: "running" }).busy).toBe(true);
        expect(designStatus({ ...written, previewStatus: "queued" }).busy).toBe(true);
    });

    it("surfaces the preview's own error", () => {
        const s = designStatus({ ...written, previewStatus: "failed", previewError: "No root composition." });
        expect(s.bad).toBe(true);
        expect(s.detail).toBe("No root composition.");
    });

    /**
     * Preview ranks BELOW the render, unlike authoring. A design that has
     * already rendered does not become more interesting for having a
     * filmstrip, and showing "Previewed" over a finished film would read as
     * a step backwards.
     */
    it("a finished render outranks a finished preview", () => {
        const s = designStatus({
            ...written,
            previewStatus: "done",
            previewFrames: [{ url: "a.png", timeMs: 0 }],
            renderStatus: "done",
            renderUrl: "https://cdn/x.mp4",
        });
        expect(s.text).toBe("Ready");
    });

    it("but it outranks written-but-unrendered, which is what the user is waiting on", () => {
        expect(designStatus({ ...written, previewStatus: "running" }).text).toBe("Previewing…");
        expect(
            designStatus({ ...written, previewFrames: [{ url: "a.png", timeMs: 0 }] }).text
        ).toBe("Previewed");
    });

    it("a failed write still outranks everything, since there is nothing to preview", () => {
        const s = designStatus({
            ...written,
            authorStatus: "failed",
            authorError: "The model returned no files.",
            previewFrames: [{ url: "a.png", timeMs: 0 }],
        });
        expect(s.text).toBe("Writing failed");
    });
});

describe("hasBeenSeen", () => {
    /**
     * The question Phase 3 exists to answer: approving something you have not
     * looked at is not approval, so the Render button leads with the preview
     * until this is true.
     */
    it("is false for a written design nobody has looked at", () => {
        expect(hasBeenSeen({ projectPrefix: "p" })).toBe(false);
        expect(hasBeenSeen({ projectPrefix: "p", previewFrames: [] })).toBe(false);
    });

    it("is true once there are frames", () => {
        expect(hasBeenSeen({ projectPrefix: "p", previewFrames: [{ url: "a.png", timeMs: 0 }] })).toBe(true);
    });

    // A rendered film on screen is a better look than any filmstrip, so a
    // re-render is not forced back through the preview.
    it("is true for an already-rendered design, filmstrip or not", () => {
        expect(hasBeenSeen({ projectPrefix: "p", renderUrl: "https://cdn/x.mp4" })).toBe(true);
    });

    it("tolerates a missing design", () => {
        expect(hasBeenSeen(null)).toBe(false);
    });
});

describe("a design that is out on someone's computer", () => {
    const out = {
        locality: "desktop" as const,
        checkedOutName: "Priya",
        checkedOutDevice: "Priya's MacBook",
        projectPrefix: "p",
    };

    it("says who has it and where", () => {
        expect(checkedOutLine(out)).toBe(
            "Priya is editing this in Trendly Studio on Priya's MacBook."
        );
    });

    it("still says something when the name or the device is missing", () => {
        expect(checkedOutLine({ locality: "desktop" })).toContain("someone's computer");
        expect(checkedOutLine({ locality: "desktop", checkedOutName: "Priya" })).toBe(
            "Priya is editing this in Trendly Studio."
        );
    });

    it("says nothing about a design that is not out", () => {
        expect(checkedOutLine({ locality: "web", checkedOutName: "Priya" })).toBe("");
        expect(isCheckedOut({})).toBe(false);
        // Every design made before sync existed.
        expect(isCheckedOut({ projectPrefix: "p" })).toBe(false);
    });

    it("outranks a stale render status", () => {
        // Otherwise the screen reads "Ready" and offers a render of a film
        // whose newest version is on a laptop.
        const s = designStatus({ ...out, renderStatus: "done", renderUrl: "u" });
        expect(s.text).toBe("On a computer");
        expect(s.busy).toBe(false);
        expect(s.bad).toBe(false);
    });

    it("outranks both money walls", () => {
        // Buying tokens does not make a film on a laptop editable here, and
        // being told about the wallet first means paying to clear the wrong
        // wall.
        expect(resolveDesignGate(null, "exhausted", out)).toBe("checked_out");
        expect(resolveDesignGate("plan_locked", null, out)).toBe("checked_out");
    });

    it("leaves an ordinary design's gates exactly as they were", () => {
        expect(resolveDesignGate(null, "exhausted", { locality: "web" })).toBe("tokens_exhausted");
        expect(resolveDesignGate(null, null, { locality: "web" })).toBe(null);
        expect(resolveDesignGate(null, "exhausted")).toBe("tokens_exhausted");
    });
});

// ─── What an export costs ─────────────────────────────────────────────────────
// A still is a screenshot: one frame, no encode, charged nothing. The backend
// now answers 200 for one even on an empty wallet, so a local gate here locks a
// user out of something the server does happily.

describe("designExportIsFree", () => {
    it("is free for a still", () => {
        expect(designExportIsFree({ kind: "still" })).toBe(true);
    });

    it("is free for a carousel of photographs", () => {
        expect(
            designExportIsFree({ kind: "slides", scenes: [{ slide: "still" }, { slide: "still" }] })
        ).toBe(true);
    });

    it("reads an ABSENT slide kind as a still", () => {
        // data-slide is omitted for the common case. Read as motion it would
        // charge every photo carousel ever made.
        expect(designExportIsFree({ kind: "slides", scenes: [{}, {}] })).toBe(true);
    });

    it("costs once one slide moves", () => {
        expect(
            designExportIsFree({ kind: "slides", scenes: [{ slide: "still" }, { slide: "motion" }] })
        ).toBe(false);
    });

    it("costs for a film, and for a design with no kind at all", () => {
        expect(designExportIsFree({ kind: "film" })).toBe(false);
        // Absent on every design made before kinds existed — those are films.
        expect(designExportIsFree({})).toBe(false);
    });

    it("claims nothing about a carousel whose scenes have not been read", () => {
        // Promising free and then charging is worse than saying nothing.
        expect(designExportIsFree({ kind: "slides" })).toBe(false);
        expect(designExportIsFree({ kind: "slides", scenes: [] })).toBe(false);
    });
});

describe("exportCostWord", () => {
    it("says free, and never a figure", () => {
        expect(exportCostWord({ kind: "still" })).toBe("free");
        expect(exportCostWord({ kind: "film" })).toBe("");
    });
});

describe("resolveExportGate", () => {
    it("does not gate a free export on an empty wallet", () => {
        // The whole point: the server would answer 200.
        expect(resolveExportGate(null, "exhausted", { kind: "still" })).toBeNull();
        expect(
            resolveExportGate(null, "exhausted", { kind: "slides", scenes: [{}, {}] })
        ).toBeNull();
    });

    it("keeps the wall for anything that costs", () => {
        expect(resolveExportGate(null, "exhausted", { kind: "film" })).toBe("tokens_exhausted");
        expect(
            resolveExportGate(null, "exhausted", { kind: "slides", scenes: [{ slide: "motion" }] })
        ).toBe("tokens_exhausted");
    });

    it("lets a backend refusal outrank the free rule", () => {
        // The server knows something we do not, and cost > 0 is now the only
        // condition under which it sends this at all.
        expect(resolveExportGate("tokens_exhausted", "healthy", { kind: "still" })).toBe(
            "tokens_exhausted"
        );
        expect(resolveExportGate("plan_locked", "healthy", { kind: "still" })).toBe("plan_locked");
    });

    it("still puts a checked-out design first", () => {
        expect(
            resolveExportGate(null, "exhausted", { kind: "still", locality: "desktop" })
        ).toBe("checked_out");
    });

    it("leaves the authoring gate untouched", () => {
        // Writing is never free, so its pre-emptive warning must survive.
        expect(resolveDesignGate(null, "exhausted", { kind: "still" })).toBe("tokens_exhausted");
    });
});

// ─── A partial export ─────────────────────────────────────────────────────────
// renderStatus "failed" WITH exports on it: the slides that worked were handed
// in, the rest were refunded. No surface had to draw this before.

describe("partialExport", () => {
    // ⚠️ `kind: "slides"` on every one of these, and it is not decoration: a
    // design with no kind IS a film, a film's export plan is one file however
    // many scenes it has, and "slide 4 did not render" is not a sentence that
    // can be true about one.
    const carousel = { kind: "slides", scenes: [{}, {}, {}, {}, {}, {}] };
    const landed = [
        { index: 0 },
        { index: 1 },
        { index: 2 },
    ];

    it("is nothing for a render that produced nothing", () => {
        expect(partialExport({ ...carousel, renderStatus: "failed" })).toBeNull();
    });

    it("is nothing for a render that did not fail", () => {
        expect(partialExport({ ...carousel, renderStatus: "done", exports: landed })).toBeNull();
    });

    it("counts what landed and names what did not", () => {
        const p = partialExport({ ...carousel, renderStatus: "failed", exports: landed })!;
        expect(p.landed).toBe(3);
        expect(p.expected).toBe(6);
        expect(p.missing).toEqual([4, 5, 6]);
        expect(p.line).toContain("Slides 4, 5 and 6 did not render");
        expect(p.line).toContain("3 of 6");
    });

    it("prefers the backend's own sentence, which knows which files failed", () => {
        const p = partialExport({
            ...carousel,
            renderStatus: "failed",
            exports: landed,
            renderError:
                "Slides 4, 5 and 6 did not render. The other 3 are ready — try the export again.",
        })!;
        expect(p.line).toContain("The other 3 are ready");
    });

    it("always says the charge came back, however the sentence was built", () => {
        // A silent correction is indistinguishable from never having been
        // refunded — and the refund clears chargedTokens, so there is no figure
        // left on the document to quote.
        const derived = partialExport({ ...carousel, renderStatus: "failed", exports: landed })!;
        const stated = partialExport({
            ...carousel,
            renderStatus: "failed",
            exports: landed,
            renderError: "Slides 4, 5 and 6 did not render.",
        })!;
        expect(derived.line).toMatch(/not been charged/i);
        expect(stated.line).toMatch(/not been charged/i);
        // And never a number, which would be one we invented.
        expect(derived.line).not.toMatch(/\d+ tokens/);
    });

    it("counts only the MASTER cut's files", () => {
        // A per-platform cut's exports belong to that cut's own lifecycle;
        // counting them would call a master failure partial because some other
        // cut had rendered.
        expect(
            partialExport({
                ...carousel,
                renderStatus: "failed",
                exports: [{ index: 0, cutKey: "instagram" }],
            })
        ).toBeNull();
    });

    it("says one slide in the singular", () => {
        const p = partialExport({
            kind: "slides",
            renderStatus: "failed",
            scenes: [{}, {}],
            exports: [{ index: 0 }],
        })!;
        expect(p.missing).toEqual([2]);
        expect(p.line).toContain("Slide 2 did not render");
        expect(p.line).toContain("1 of 2 slide is ready");
    });

    it("opens the derived sentence with a word, not a space", () => {
        // `.trim()` used to bind to the second string literal of the
        // concatenation instead of the whole sentence, so every derived detail
        // began " Slide 4 …" — visible in status.detail.
        const p = partialExport({ ...carousel, renderStatus: "failed", exports: landed })!;
        expect(p.line).toBe(p.line.trim());
        expect(p.line.startsWith("Slides 4, 5 and 6")).toBe(true);
    });

    // ── The export PLAN, not the scene list ──────────────────────────────
    it("never calls a film's scenes slides", () => {
        // A four-scene film renders as ONE file. Exported, edited, exported
        // again and failed: failed WITH that one export still on it, because a
        // failure does not clear exports. Read from the scene list this
        // reported "slides 2, 3 and 4 did not render" about a film with no
        // slides — and the label above it said "Some slides failed".
        const film = {
            renderStatus: "failed" as const,
            scenes: [{}, {}, {}, {}],
            exports: [{ index: 0 }],
            renderError: "The render failed.",
        };
        expect(partialExport(film)).toBeNull();
        expect(partialExport({ ...film, kind: "film" })).toBeNull();
        const s = designStatus({ ...film, projectPrefix: "p" });
        expect(s.text).toBe("Render failed");
        expect(s.detail).toBe("The render failed.");
    });

    it("never calls a still's scenes slides either", () => {
        expect(
            partialExport({
                kind: "still",
                renderStatus: "failed",
                scenes: [{}, {}, {}],
                exports: [{ index: 0 }],
            })
        ).toBeNull();
    });

    it("caps the plan where the backend caps it", () => {
        // CappedPlan drops everything past the tenth slide, so slides 11 and 12
        // are never rendered, never charged — and can never be missing.
        const twelve = { kind: "slides", scenes: Array.from({ length: 12 }, () => ({})) };
        const p = partialExport({
            ...twelve,
            renderStatus: "failed",
            exports: Array.from({ length: 7 }, (_, i) => ({ index: i })),
        })!;
        expect(p.expected).toBe(10);
        expect(p.missing).toEqual([8, 9, 10]);
        expect(p.line).toContain("7 of 10");
    });

    it("is nothing when every slide the plan asked for landed", () => {
        // Ten of a twelve-scene carousel IS the whole plan. Counted against the
        // scene list it read as two slides short.
        expect(
            partialExport({
                kind: "slides",
                scenes: Array.from({ length: 12 }, () => ({})),
                renderStatus: "failed",
                exports: Array.from({ length: 10 }, (_, i) => ({ index: i })),
            })
        ).toBeNull();
    });

    it("ignores a file at an index the plan never asked for", () => {
        // exports_partial.go refuses an unplanned index outright; a file
        // nobody planned says nothing about what is missing.
        expect(
            partialExport({
                kind: "slides",
                scenes: [{}, {}],
                renderStatus: "failed",
                exports: [{ index: 7 }],
            })
        ).toBeNull();
    });
});

describe("expectedExportCount", () => {
    it("is one file for a film, whatever its scenes", () => {
        expect(expectedExportCount({ scenes: [{}, {}, {}, {}] })).toBe(1);
        expect(expectedExportCount({ kind: "film", scenes: [{}, {}] })).toBe(1);
    });

    it("is one frame for a still", () => {
        expect(expectedExportCount({ kind: "still", scenes: [{}, {}, {}] })).toBe(1);
    });

    it("is one file per slide for a carousel, capped", () => {
        expect(expectedExportCount({ kind: "slides", scenes: [{}, {}, {}] })).toBe(3);
        expect(
            expectedExportCount({ kind: "slides", scenes: Array.from({ length: 14 }, () => ({})) })
        ).toBe(MAX_CAROUSEL_SLIDES);
    });

    it("falls back to the still plan for a carousel whose scenes were never parsed", () => {
        // slidePlans does exactly this rather than planning nothing: an empty
        // plan would have the render report success with no files.
        expect(expectedExportCount({ kind: "slides" })).toBe(1);
        expect(expectedExportCount({ kind: "slides", scenes: [] })).toBe(1);
    });
});

describe("designStatus on a partial export", () => {
    it("says some slides failed, not that the export produced nothing", () => {
        const s = designStatus({
            kind: "slides",
            projectPrefix: "p",
            renderStatus: "failed",
            scenes: [{}, {}, {}],
            exports: [{ index: 0 }],
            renderError: "Slides 2 and 3 did not render. The other 1 is ready.",
        });
        expect(s.text).toBe("Some slides failed");
        expect(s.detail).toContain("The other 1 is ready");
        expect(s.detail).toMatch(/not been charged/i);
        expect(s.bad).toBe(true);
        expect(s.busy).toBe(false);
    });

    it("still reports a total failure as one", () => {
        const s = designStatus({ projectPrefix: "p", renderStatus: "failed", renderError: "boom" });
        expect(s.text).toBe("Render failed");
        expect(s.detail).toBe("boom");
    });
});
