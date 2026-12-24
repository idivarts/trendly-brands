import { filmToShow, newDesignBody, pickDesignForContent } from "@/components/contents/detail/design-v3";

describe("pickDesignForContent", () => {
    it("has nothing to open when the post has no designs", () => {
        expect(pickDesignForContent([])).toBeNull();
        expect(pickDesignForContent(null)).toBeNull();
        expect(pickDesignForContent(undefined)).toBeNull();
    });

    it("opens the only one", () => {
        expect(pickDesignForContent([{ id: "a" }])).toBe("a");
    });

    it("opens the one most recently worked on, whatever order they arrive in", () => {
        // The backend sorts updatedAt-descending. This must not depend on it:
        // a list that arrives another way would otherwise open a film the user
        // abandoned, with nothing on screen to say why.
        const designs = [
            { id: "old", updatedAt: 100 },
            { id: "newest", updatedAt: 300 },
            { id: "middle", updatedAt: 200 },
        ];
        expect(pickDesignForContent(designs)).toBe("newest");
        expect(pickDesignForContent([...designs].reverse())).toBe("newest");
    });

    it("falls back to createdAt for a design nobody has edited", () => {
        expect(
            pickDesignForContent([
                { id: "a", createdAt: 10 },
                { id: "b", createdAt: 20 },
            ])
        ).toBe("b");
    });

    it("keeps the given order on a tie", () => {
        // All untouched: the backend's own ordering is better than an
        // arbitrary one.
        expect(pickDesignForContent([{ id: "first" }, { id: "second" }])).toBe("first");
    });
});

describe("newDesignBody", () => {
    it("takes the canvas from the content type, not the studio's default", () => {
        // The studio defaults to vertical. A square post created at 1080x1920
        // gets a film written at the wrong shape before anyone can fix it.
        expect(newDesignBody("post", "c1")).toMatchObject({ width: 1080, height: 1080 });
        expect(newDesignBody("reel", "c1")).toMatchObject({ width: 1080, height: 1920 });
        expect(newDesignBody("story", "c1")).toMatchObject({ width: 1080, height: 1920 });
        expect(newDesignBody("carousel", "c1")).toMatchObject({ width: 1080, height: 1080 });
        expect(newDesignBody("video", "c1")).toMatchObject({ width: 1920, height: 1080 });
    });

    it("links the design to the post", () => {
        expect(newDesignBody("reel", "c123").contentId).toBe("c123");
    });
});

describe("filmToShow", () => {
    /*
     * The render is the file that publishes. A post holding one while
     * playing its player reads as unfinished when it is not — which is the
     * bug this rule exists for: a film rendered in Trendly Studio reached
     * the post and the post went on saying it had nothing in it.
     */
    it("shows the render when there is one, even though a player exists too", () => {
        expect(filmToShow({ renderUrl: "https://cdn/f.mp4", previewUrl: "https://cdn/p.html" }))
            .toEqual({ kind: "render", url: "https://cdn/f.mp4" });
        expect(filmToShow({ renderUrl: "https://cdn/f.mp4" }))
            .toEqual({ kind: "render", url: "https://cdn/f.mp4" });
    });

    // The player is the whole reason an unrendered film is viewable at all:
    // it exists as soon as the film is written, where the MP4 costs a render.
    it("falls back to the player when nothing has been exported", () => {
        expect(filmToShow({ previewUrl: "https://cdn/p.html" }))
            .toEqual({ kind: "player", url: "https://cdn/p.html" });
    });

    /*
     * A design is created EMPTY the moment someone presses "Design with AI"
     * and stays empty until the chat writes it something. That state is
     * ordinary and lasts as long as the user takes — it must not read as a
     * failure, and it must not be mistaken for a film either.
     */
    it("says there is nothing when the design has produced neither", () => {
        expect(filmToShow({})).toEqual({ kind: "nothing" });
        expect(filmToShow({ renderUrl: "", previewUrl: "" })).toEqual({ kind: "nothing" });
        expect(filmToShow(null)).toEqual({ kind: "nothing" });
        expect(filmToShow(undefined)).toEqual({ kind: "nothing" });
    });
});
