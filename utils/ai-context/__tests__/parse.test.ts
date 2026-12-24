import { contextLabel, parseDesignAiContext } from "../parse";

describe("parseDesignAiContext", () => {
    it("keeps the blocks the backend sent, in order", () => {
        const got = parseDesignAiContext({
            contentId: "C1",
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
        contentId: "C1",
        blocks: keys.map((key) => ({ key, title: key, body: "x" })),
    });

    it("names every block it knows a phrase for", () => {
        expect(contextLabel(ctx(["film", "content", "designSystem"]))).toBe(
            "Knows this film, the content it is for, and your brand kit"
        );
    });

    it("joins two with and, and leaves one alone", () => {
        expect(contextLabel(ctx(["film", "designSystem"]))).toBe(
            "Knows this film and your brand kit"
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
