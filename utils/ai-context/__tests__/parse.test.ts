import { contextLabel, parseDesignAiContext, reachCount} from "../parse";

describe("parseDesignAiContext", () => {
    it("keeps the blocks the backend sent, in order", () => {
        const got = parseDesignAiContext({
            contentId: "C1", reach: [],
            blocks: [
                { key: "film", title: "The film on screen", body: "name: reel" },
                { key: "content", title: "The content this film is for", body: "Title: Sale" },
            ],
        });

        expect(got.contentId).toBe("C1");
        expect(got.blocks.map((b) => b.key)).toEqual(["film", "content"]);
    });

    it("drops a block with nothing in it", () => {
        // A heading over an empty body reads as "it was told this and it is
        // blank", which is a worse answer than not listing it.
        const got = parseDesignAiContext({
            blocks: [
                { key: "film", title: "Film", body: "   " },
                { key: "content", title: "Content", body: "Title: Sale" },
            ],
        });

        expect(got.blocks).toHaveLength(1);
        expect(got.blocks[0].key).toBe("content");
    });

    it("survives a response of the wrong shape", () => {
        // A downloaded desktop build can outlive the backend it shipped
        // against, so this is a real case and must not throw.
        for (const bad of [null, undefined, "nope", 7, { blocks: "nope" }, { blocks: [null, 1] }]) {
            const got = parseDesignAiContext(bad);
            expect(got.blocks).toEqual([]);
            expect(got.contentId).toBe("");
        }
    });

    it("gives a titleless block a neutral heading rather than dropping it", () => {
        const got = parseDesignAiContext({ blocks: [{ key: "x", body: "something real" }] });

        expect(got.blocks).toHaveLength(1);
        expect(got.blocks[0].title).toBe("Context");
    });
});

describe("contextLabel", () => {
    const ctx = (keys: string[]) => ({
        contentId: "C1", reach: [],
        blocks: keys.map((key) => ({ key, title: key, body: "x" })),
    });

    it("names every block it knows a phrase for", () => {
        expect(contextLabel(ctx(["film", "content", "designSystem"]))).toBe(
            "Knows this film, the content it is for, and your brand's voice"
        );
    });

    it("joins two with and, and leaves one alone", () => {
        expect(contextLabel(ctx(["film", "designSystem"]))).toBe(
            "Knows this film and your brand's voice"
        );
        expect(contextLabel(ctx(["film"]))).toBe("Knows this film");
    });

    /*
     * A block with no phrase is left OUT of the label rather than shown as
     * a key. Incomplete beats wrong: the blocks are one tap away and always
     * complete, and "Knows this film and renderFindings" is worse than a
     * label that does not mention it.
     */
    it("does not name a block key it has no phrase for", () => {
        expect(contextLabel(ctx(["film", "somethingNew"]))).toBe("Knows this film");
        expect(contextLabel(ctx(["onlyNew"]))).toBe("Knows about this film");
        expect(contextLabel(null)).toBe("");
    });
});

/*
 * Reach arrived after the blocks did. The web app reloads, so it is never
 * older than its backend — but the desktop app is DOWNLOADED, and these two
 * parsers are deliberate mirrors. A web parser that threw on a missing
 * reach would be a difference between the two, which is exactly what the
 * mirroring exists to prevent.
 */
describe("what the assistant can fetch", () => {
    it("reads an answer with no reach as no reach", () => {
        const got = parseDesignAiContext({
            blocks: [{ key: "film", title: "f", body: "x" }],
            contentId: "",
        });
        expect(got.reach).toEqual([]);
        expect(reachCount(got)).toBe(0);
        expect(got.blocks).toHaveLength(1);
    });

    it("parses and totals the groups", () => {
        const got = parseDesignAiContext({
            blocks: [],
            contentId: "",
            reach: [
                { key: "film", title: "This film", note: "The timeline", count: 3 },
                { key: "brand", title: "Your brand standard", note: "", count: 5 },
            ],
        });
        expect(got.reach).toHaveLength(2);
        expect(got.reach[0]?.title).toBe("This film");
        expect(reachCount(got)).toBe(8);
    });

    // A row with no count or no title would draw as a capability that is
    // present and empty, which reads as broken rather than absent.
    it("drops a row with nothing to say", () => {
        const got = parseDesignAiContext({
            blocks: [],
            contentId: "",
            reach: [
                { key: "a", title: "Fine", note: "n", count: 2 },
                { key: "b", title: "Zero", note: "n", count: 0 },
                { key: "c", title: "", note: "n", count: 4 },
                null,
                "nope",
            ],
        });
        expect(got.reach.map((g) => g.key)).toEqual(["a"]);
        expect(reachCount(got)).toBe(2);
    });

    it("counts nothing as zero", () => {
        expect(reachCount(null)).toBe(0);
    });
});
