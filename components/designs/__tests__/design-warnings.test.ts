import {
    CHECK_WARNINGS_BLOCK_RENDER,
    checkIsCurrent,
    checkNotice,
    checkWarnings,
    hasCheckWarnings,
} from "../design-warnings";

const PREFIX = "design-projects/brand-1/design-1/revisions/4";

/** A film the gate looked at and had two things to say about. */
const checked = {
    projectPrefix: PREFIX,
    checkedPrefix: PREFIX,
    checkWarnings: [
        "Video slot outlasts its source by 1.9s.",
        "Contrast is 2.94:1; WCAG AA requires 3:1.",
    ],
};

describe("checkIsCurrent", () => {
    it("is true when the gate looked at the revision on screen", () => {
        expect(checkIsCurrent(checked)).toBe(true);
    });

    it("is false once the film has been edited past what was checked", () => {
        // An edit allocates revisions/5; the gate has not run on it.
        expect(
            checkIsCurrent({
                ...checked,
                projectPrefix: "design-projects/brand-1/design-1/revisions/5",
            })
        ).toBe(false);
    });

    it("is false for a film the gate never reached", () => {
        expect(checkIsCurrent({ projectPrefix: PREFIX })).toBe(false);
    });

    it("does not count two missing prefixes as a match", () => {
        // A design with no project has nothing for the gate to have looked at,
        // so "" === "" must not read as "checked, and clean".
        expect(checkIsCurrent({})).toBe(false);
        expect(checkIsCurrent(null)).toBe(false);
        expect(checkIsCurrent(undefined)).toBe(false);
    });
});

describe("checkWarnings", () => {
    it("returns the backend's lines, in the backend's order", () => {
        expect(checkWarnings(checked)).toEqual([
            "Video slot outlasts its source by 1.9s.",
            "Contrast is 2.94:1; WCAG AA requires 3:1.",
        ]);
    });

    it("withholds warnings that describe a revision the user has moved past", () => {
        const stale = {
            ...checked,
            projectPrefix: "design-projects/brand-1/design-1/revisions/5",
        };
        expect(checkWarnings(stale)).toEqual([]);
        expect(hasCheckWarnings(stale)).toBe(false);
    });

    it("reads a checked film with no findings as clean", () => {
        expect(checkWarnings({ projectPrefix: PREFIX, checkedPrefix: PREFIX })).toEqual([]);
        expect(hasCheckWarnings({ projectPrefix: PREFIX, checkedPrefix: PREFIX })).toBe(false);
    });

    it("drops blank lines rather than rendering an empty row", () => {
        expect(
            checkWarnings({ ...checked, checkWarnings: ["", "   ", " real "] })
        ).toEqual(["real"]);
    });

    it("says nothing about a design that does not exist yet", () => {
        expect(checkWarnings(null)).toEqual([]);
        expect(checkWarnings(undefined)).toEqual([]);
    });
});

describe("checkNotice", () => {
    it("is null when there is nothing to say", () => {
        expect(checkNotice({ projectPrefix: PREFIX, checkedPrefix: PREFIX })).toBeNull();
        expect(checkNotice(null)).toBeNull();
    });

    it("counts, rather than summarising", () => {
        const notice = checkNotice(checked);
        expect(notice?.title).toBe("2 things worth a look");
        expect(notice?.lines).toHaveLength(2);
    });

    it("folds more than one finding behind the count", () => {
        expect(checkNotice(checked)?.foldable).toBe(true);
    });

    it("prints a lone finding rather than hiding it behind a tap", () => {
        const one = checkNotice({ ...checked, checkWarnings: ["Only this."] });
        expect(one?.title).toBe("One thing worth a look");
        expect(one?.foldable).toBe(false);
        expect(one?.lines).toEqual(["Only this."]);
    });

    it("is null for a stale check even when it carried findings", () => {
        expect(
            checkNotice({
                ...checked,
                projectPrefix: "design-projects/brand-1/design-1/revisions/5",
            })
        ).toBeNull();
    });
});

describe("rendering is not blocked by a warning", () => {
    it("stays false — the gate already chose not to refuse these", () => {
        expect(CHECK_WARNINGS_BLOCK_RENDER).toBe(false);
    });
});
