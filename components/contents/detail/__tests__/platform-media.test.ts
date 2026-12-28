import {
    overrides,
    platformMediaTiles,
    platformMediaWorthShowing,
    platformsWithOwnMedia,
    tileOriginLine,
    variationFor,
    type MediaVariation,
    type PlatformMediaInput,
} from "../platform-media";

const film = (url: string) => ({ type: "video" as const, playUrl: url });
const photo = (url: string) => ({ type: "image" as const, imageUrl: url });

/** A post going to three platforms, with Instagram and YouTube on their own cuts. */
const cutPost: PlatformMediaInput = {
    platforms: ["instagram", "youtube", "linkedin"],
    attachments: [film("master.mp4")],
    caption: "the generic caption",
    hashtags: "#generic",
    variations: [
        {
            platform: "instagram",
            attachments: [film("ig-9x16.mp4")],
            overriddenFields: ["attachments", "caption"],
            caption: "the instagram caption",
        },
        {
            platform: "youtube",
            attachments: [film("yt-16x9.mp4")],
            overriddenFields: ["attachments"],
        },
        { platform: "linkedin", overriddenFields: [] },
    ],
};

describe("platformMediaTiles", () => {
    it("gives each destination the film its own cut produced", () => {
        const tiles = platformMediaTiles(cutPost);
        expect(tiles.map((t) => t.platform)).toEqual(["instagram", "youtube", "linkedin"]);
        expect(tiles[0].show).toEqual({ kind: "render", url: "ig-9x16.mp4" });
        expect(tiles[1].show).toEqual({ kind: "render", url: "yt-16x9.mp4" });
    });

    it("leaves a platform that overrode nothing on the post's own film", () => {
        // The live inheritance is the point of a variation being an override
        // document rather than a snapshot: editing the generic film reaches
        // every platform that has not taken its own.
        const li = platformMediaTiles(cutPost).find((t) => t.platform === "linkedin")!;
        expect(li.origin).toBe("generic");
        expect(li.show).toEqual({ kind: "render", url: "master.mp4" });
    });

    it("reports whether the caption is the platform's own, separately from the film", () => {
        const tiles = platformMediaTiles(cutPost);
        expect(tiles[0].captionOrigin).toBe("own"); // instagram overrode both
        expect(tiles[1].captionOrigin).toBe("generic"); // youtube took the film only
    });

    it("keeps the post's own order and does not repeat a platform", () => {
        const tiles = platformMediaTiles({
            ...cutPost,
            platforms: ["youtube", "instagram", "youtube"],
        });
        expect(tiles.map((t) => t.platform)).toEqual(["youtube", "instagram"]);
    });

    it("says a platform has its own media and nothing in it when its cut is unrendered", () => {
        // A created-but-unrendered cut routes nothing, so the variation can
        // carry an explicit empty override. "Overridden to empty" is a real
        // state and distinct from "inherited" — overriddenFields is what says
        // which, not key presence.
        const tiles = platformMediaTiles({
            ...cutPost,
            variations: [{ platform: "instagram", attachments: [], overriddenFields: ["attachments"] }],
        });
        const ig = tiles.find((t) => t.platform === "instagram")!;
        expect(ig.origin).toBe("own");
        expect(ig.show.kind).toBe("nothing");
    });

    it("draws a carousel platform as its slides", () => {
        const tiles = platformMediaTiles({
            platforms: ["instagram"],
            attachments: [],
            caption: "",
            hashtags: "",
            multi: true,
            variations: [
                {
                    platform: "instagram",
                    attachments: [photo("a.png"), film("b.mp4"), photo("c.png")],
                    overriddenFields: ["attachments"],
                },
            ],
        });
        expect(tiles[0].show).toEqual({ kind: "slides" });
    });

    it("keys the single-file case on the URL, not on the declared type", () => {
        // An attachment typed "video" whose only URL is an imageUrl is a
        // photograph — a <video> pointed at a PNG decodes to nothing at all.
        const tiles = platformMediaTiles({
            platforms: ["instagram"],
            attachments: [{ type: "video", imageUrl: "still.png" }],
            caption: "",
            hashtags: "",
        });
        expect(tiles[0].show).toEqual({ kind: "photo", url: "still.png" });
    });

    it("takes variations as a map as readily as a list", () => {
        const byPlatform: Record<string, MediaVariation> = {
            instagram: {
                platform: "instagram",
                attachments: [film("ig.mp4")],
                overriddenFields: ["attachments"],
            },
        };
        const tiles = platformMediaTiles({ ...cutPost, variations: byPlatform });
        expect(tiles[0].show).toEqual({ kind: "render", url: "ig.mp4" });
        // And the platforms with no entry in the map still inherit.
        expect(tiles[2].origin).toBe("generic");
    });

    it("produces nothing for a post that targets nowhere", () => {
        expect(platformMediaTiles({ ...cutPost, platforms: [] })).toEqual([]);
    });
});

describe("platformMediaWorthShowing", () => {
    it("shows the row once a platform carries its own media", () => {
        expect(platformMediaWorthShowing(cutPost)).toBe(true);
    });

    it("stays hidden when every platform publishes the same files", () => {
        // A row of identical tiles would invent a distinction that is not there.
        expect(
            platformMediaWorthShowing({
                ...cutPost,
                variations: [{ platform: "instagram", overriddenFields: ["caption"] }],
            })
        ).toBe(false);
    });

    it("stays hidden on a single-platform post", () => {
        // Must behave exactly as it does today.
        expect(
            platformMediaWorthShowing({
                ...cutPost,
                platforms: ["instagram"],
            })
        ).toBe(false);
    });

    it("stays hidden with no variations at all", () => {
        expect(platformMediaWorthShowing({ ...cutPost, variations: undefined })).toBe(false);
    });
});

describe("platformsWithOwnMedia", () => {
    it("names the platforms publishing their own film, in the post's order", () => {
        expect(platformsWithOwnMedia(cutPost)).toEqual(["instagram", "youtube"]);
    });

    it("is empty when nothing is overridden", () => {
        expect(platformsWithOwnMedia({ ...cutPost, variations: [] })).toEqual([]);
    });
});

describe("overrides and variationFor", () => {
    it("reads overriddenFields rather than key presence", () => {
        // A variation can hold a caption from an earlier edit that was reset:
        // the key may linger locally, the list is what publishes.
        const v: MediaVariation = { platform: "instagram", caption: "old", overriddenFields: [] };
        expect(overrides(v, "caption")).toBe(false);
    });

    it("finds a platform's variation and returns nothing for one with none", () => {
        expect(variationFor(cutPost, "instagram")?.platform).toBe("instagram");
        expect(variationFor(cutPost, "twitter")).toBeUndefined();
    });
});

describe("tileOriginLine", () => {
    const tiles = platformMediaTiles(cutPost);

    it("says whose media a tile is showing", () => {
        expect(tileOriginLine(tiles[0])).toBe("Instagram has its own");
        expect(tileOriginLine(tiles[2])).toBe("From the post");
    });

    it("does not claim a film exists when the tile is empty", () => {
        expect(
            tileOriginLine({ ...tiles[2], show: { kind: "nothing" } })
        ).toBe("Nothing to post yet");
    });
});
