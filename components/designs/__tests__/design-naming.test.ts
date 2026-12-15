import {
    MAX_DESIGN_NAME,
    designNameFromText,
    isPlaceholderName,
} from "../design-naming";

describe("isPlaceholderName", () => {
    it("knows the two names that actually shipped", () => {
        // Both are literals in the codebase today, so films carrying them
        // exist and renaming one on its first prompt is the point.
        expect(isPlaceholderName("Untitled design")).toBe(true);
        expect(isPlaceholderName("Design for this post")).toBe(true);
    });

    it("treats nothing at all as unnamed", () => {
        expect(isPlaceholderName("")).toBe(true);
        expect(isPlaceholderName("   ")).toBe(true);
        expect(isPlaceholderName(null)).toBe(true);
        expect(isPlaceholderName(undefined)).toBe(true);
    });

    it("ignores case and surrounding space, because a rename round-trips", () => {
        expect(isPlaceholderName("  untitled DESIGN ")).toBe(true);
    });

    it("never claims a name a person chose", () => {
        // ⚠️ The one that must not regress. Auto-naming fires on the first
        // prompt, and a false positive here renames a film the user named.
        expect(isPlaceholderName("Untitled design — launch cut")).toBe(false);
        expect(isPlaceholderName("Design for this post office campaign")).toBe(false);
        expect(isPlaceholderName("Spring launch")).toBe(false);
    });
});

describe("designNameFromText", () => {
    it("uses the text when there is text", () => {
        expect(designNameFromText("Spring launch reel", "fallback")).toBe("Spring launch reel");
    });

    it("falls back when there is nothing usable", () => {
        for (const empty of ["", "   ", "\n\n", null, undefined]) {
            expect(designNameFromText(empty, "Design for this post")).toBe("Design for this post");
        }
    });

    it("strips the (Copy) suffixes a duplicated post carries", () => {
        // Straight from the screenshot that prompted this work. Without the
        // strip, the suffixes are what survive the 60-character cap and the
        // words that tell two films apart are what get cut.
        const title = "I stopped doing this one thing — and reclaimed 2 hours every day (Copy) (Copy)";
        const got = designNameFromText(title, "fallback");
        expect(got).not.toMatch(/copy/i);
        expect(got.length).toBeLessThanOrEqual(MAX_DESIGN_NAME);
        expect(got).toBe("I stopped doing this one thing — and reclaimed 2 hours…");
    });

    it("collapses the newlines a brief arrives with", () => {
        expect(designNameFromText("Make a reel\n\nabout   cold brew", "f")).toBe(
            "Make a reel about cold brew"
        );
    });

    it("cuts on a word boundary and says it cut", () => {
        const long = "a".repeat(10) + " " + "b".repeat(10) + " " + "c".repeat(80);
        const got = designNameFromText(long, "f");
        expect(got.length).toBeLessThanOrEqual(MAX_DESIGN_NAME);
        expect(got.endsWith("…")).toBe(true);
        // Cut at the space, not through the run of c's.
        expect(got).toBe("aaaaaaaaaa bbbbbbbbbb…");
    });

    it("does not add an ellipsis to a name that fits", () => {
        const exact = "x".repeat(MAX_DESIGN_NAME);
        expect(designNameFromText(exact, "f")).toBe(exact);
        expect(designNameFromText("Short one", "f")).toBe("Short one");
    });

    it("still cuts a single word longer than the cap", () => {
        // No boundary to cut on. Mid-word beats a row that pushes the date
        // and the menu off the line.
        const got = designNameFromText("z".repeat(200), "f");
        expect(got.length).toBeLessThanOrEqual(MAX_DESIGN_NAME);
        expect(got.endsWith("…")).toBe(true);
    });

    it("leaves no dangling punctuation before the ellipsis", () => {
        // Long enough to actually truncate, and cut right after a comma.
        const got = designNameFromText(
            "Why our cold brew beats the rest, and what we changed to get there",
            "f"
        );
        expect(got.endsWith("…")).toBe(true);
        expect(got).not.toMatch(/[\s,.;:—-]…$/);
    });

    it("cuts mid-word rather than return a name that says nothing", () => {
        // The boundary is at 1. Keeping it would name the film "I…".
        const got = designNameFromText("I " + "z".repeat(100), "f");
        expect(got.startsWith("I zzz")).toBe(true);
    });
});
