import { newDesignBody, pickDesignForContent } from "@/components/contents/detail/design-v3";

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
