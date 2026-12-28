import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import {
    contentPublishGates,
    destinationBlockMap,
    destinationWarnings,
    MAX_INSTAGRAM_CAROUSEL,
} from "../publish-readiness";

const img: Attachment = { type: "image", imageUrl: "https://x/a.jpg" };
const vid: Attachment = { type: "video", playUrl: "https://x/a.mp4" };
const base = { caption: "Hello", title: "T", hashtags: "", attachments: [] as Attachment[] };

describe("contentPublishGates", () => {
    it("requires an image for a post", () => {
        const g = contentPublishGates({ ...base, contentFormat: "post" });
        expect(g.map((x) => x.section)).toContain("media");
        expect(contentPublishGates({ ...base, contentFormat: "post", attachments: [img] })).toEqual([]);
    });

    it("requires 2+ SLIDES for a carousel, of either kind", () => {
        expect(contentPublishGates({ ...base, contentFormat: "carousel", attachments: [img] })[0].message)
            .toMatch(/add one more/i);
        expect(
            contentPublishGates({ ...base, contentFormat: "carousel", attachments: [img, img] })
        ).toEqual([]);
        // ⚠️ The rule this file used to get wrong. The publisher builds a
        // carousel child from a video too, so an image + a video is a
        // publishable carousel — counting only images refused it and told the
        // user to add an image to a post that had the slides it needed.
        expect(
            contentPublishGates({ ...base, contentFormat: "carousel", attachments: [img, vid] })
        ).toEqual([]);
        expect(
            contentPublishGates({ ...base, contentFormat: "carousel", attachments: [vid, vid] })
        ).toEqual([]);
    });

    it("counts a slide by its URL, not its type", () => {
        // What the backend does (carousel.go → carouselChildren). An
        // attachment typed "video" with no URL yet is not a slide on either
        // side; counting it here would promise two and be refused at publish.
        const empty: Attachment = { type: "video" };
        expect(
            contentPublishGates({ ...base, contentFormat: "carousel", attachments: [img, empty] })[0]
                .message
        ).toMatch(/add one more/i);
    });

    it("does NOT gate a carousel over the cap — Instagram truncates, it does not refuse", () => {
        const many = Array.from({ length: MAX_INSTAGRAM_CAROUSEL + 2 }, () => img);
        expect(contentPublishGates({ ...base, contentFormat: "carousel", attachments: many })).toEqual([]);
    });

    it("requires a video for reel and video", () => {
        (["reel", "video"] as const).forEach((f) => {
            expect(contentPublishGates({ ...base, contentFormat: f, attachments: [img] })).toHaveLength(1);
            expect(contentPublishGates({ ...base, contentFormat: f, attachments: [vid] })).toEqual([]);
        });
    });

    it("requires text for a text post, and a caption for everything else", () => {
        expect(contentPublishGates({ ...base, caption: "", contentFormat: "text" })[0].section).toBe("caption");
        expect(contentPublishGates({ ...base, caption: "", contentFormat: "post", attachments: [img] })[0].section)
            .toBe("caption");
        // Hashtags alone satisfy it — buildCaption() joins both.
        expect(
            contentPublishGates({ ...base, caption: "", hashtags: "#hi", contentFormat: "text" })
        ).toEqual([]);
    });

    it("does not gate a live content", () => {
        expect(contentPublishGates({ ...base, contentFormat: "live" })).toEqual([]);
    });
});

describe("destinationBlockMap", () => {
    const dest = (platform: any, id = platform) => ({ socialAccountId: id, platform });

    it("blocks YouTube without a video or title", () => {
        const noVid = destinationBlockMap([dest("youtube")], {}, { ...base, contentFormat: "video" });
        expect(noVid.get("youtube")).toMatch(/video/i);
        const noTitle = destinationBlockMap(
            [dest("youtube")], {},
            { ...base, title: "", contentFormat: "video", attachments: [vid] }
        );
        expect(noTitle.get("youtube")).toMatch(/title/i);
        // Title from platformOptions satisfies it.
        expect(
            destinationBlockMap(
                [dest("youtube")], { youtubeTitle: "My video" },
                { ...base, title: "", contentFormat: "video", attachments: [vid] }
            ).size
        ).toBe(0);
    });

    it("blocks Reddit without a subreddit, then without a title", () => {
        const i = { ...base, contentFormat: "text" as const };
        expect(destinationBlockMap([dest("reddit")], {}, i).get("reddit")).toMatch(/subreddit/i);
        expect(
            destinationBlockMap([dest("reddit")], { redditSubreddit: "startups" }, i).get("reddit")
        ).toMatch(/title/i);
        expect(
            destinationBlockMap(
                [dest("reddit")], { redditSubreddit: "startups", redditTitle: "Hi" }, i
            ).size
        ).toBe(0);
    });

    it("blocks an incompatible format/platform pair", () => {
        // Instagram has no text-post format.
        expect(
            destinationBlockMap([dest("instagram")], {}, { ...base, contentFormat: "text" }).get("instagram")
        ).toMatch(/can't post/i);
    });

    it("does NOT block X for a long caption (it auto-threads)", () => {
        expect(
            destinationBlockMap(
                [dest("twitter")], {},
                { ...base, caption: "x".repeat(900), contentFormat: "text" }
            ).size
        ).toBe(0);
    });

    it("blocks only the offending destination, leaving the rest publishable", () => {
        const m = destinationBlockMap(
            [dest("instagram"), dest("twitter"), dest("reddit")], {},
            { ...base, contentFormat: "post", attachments: [img] }
        );
        expect(m.has("reddit")).toBe(true);
        expect(m.has("instagram")).toBe(false);
        expect(m.has("twitter")).toBe(false);
    });
});

describe("design render gating", () => {
    const img: Attachment = { type: "image", imageUrl: "https://x/a.jpg" };
    const i = { caption: "Hi", title: "T", hashtags: "", contentFormat: "post" as const };

    it("blocks an unrendered film with film-specific copy", () => {
        const g = contentPublishGates({ ...i, attachments: [], designRenderState: "never" });
        expect(g).toHaveLength(1);
        expect(g[0].section).toBe("media");
        expect(g[0].message).toMatch(/render your film/i);
        // Not the generic "add an image", which would send them to an upload
        // button they don't need.
        expect(g[0].message).not.toMatch(/add an image/i);
    });

    it("blocks a STALE design even though attachments exist", () => {
        // The dangerous case: media checks would pass, and publishing would ship
        // a render that doesn't match the canvas on screen.
        expect(
            contentPublishGates({ ...i, attachments: [img], designRenderState: undefined })
        ).toEqual([]);
        const g = contentPublishGates({ ...i, attachments: [img], designRenderState: "stale" });
        expect(g).toHaveLength(1);
        expect(g[0].message).toMatch(/re-render/i);
    });

    it("lets a current design through", () => {
        expect(
            contentPublishGates({ ...i, attachments: [img], designRenderState: "current" })
        ).toEqual([]);
    });

    it("still applies the normal media rules when no design is involved", () => {
        expect(contentPublishGates({ ...i, attachments: [] })[0].message).toMatch(/add an image/i);
    });
});

describe("carousels, per destination", () => {
    const dest = (platform: any, id = platform) => ({ socialAccountId: id, platform });
    const carousel = (attachments: Attachment[]) => ({
        ...base,
        contentFormat: "carousel" as const,
        attachments,
    });

    it("blocks LinkedIn when too few photographs are left to be a carousel", () => {
        // linkedInImageSubset refuses below 2 images: there is no multi-image
        // post to make, and publishing the one photograph alone would quietly
        // turn a carousel into something else.
        const m = destinationBlockMap([dest("linkedin")], {}, carousel([img, vid]));
        expect(m.get("linkedin")).toMatch(/photo slides/i);
        // Instagram takes the same post happily — only the one destination is
        // blocked, which is the whole point of the destination tier.
        expect(
            destinationBlockMap([dest("instagram")], {}, carousel([img, vid])).size
        ).toBe(0);
    });

    it("does not block LinkedIn when enough photographs remain", () => {
        expect(
            destinationBlockMap([dest("linkedin")], {}, carousel([img, img, vid])).size
        ).toBe(0);
    });

    it("applies the same rule to a LinkedIn page", () => {
        expect(
            destinationBlockMap([dest("linkedin_page")], {}, carousel([img, vid])).get("linkedin_page")
        ).toMatch(/photo slides/i);
    });

    it("warns, naming the platform and the slides, when LinkedIn will drop video", () => {
        const w = destinationWarnings([dest("linkedin")], carousel([img, vid, img, img, vid]));
        expect(w).toHaveLength(1);
        expect(w[0].message).toMatch(/linkedin/i);
        // The slides by number, as a person counts them on the strip — "2
        // slides were dropped" is a bug report; naming them is a decision.
        expect(w[0].message).toMatch(/slides 2 and 5/);
        expect(w[0].message).toMatch(/3 photographs/);
    });

    it("says nothing when a carousel is all photographs", () => {
        expect(destinationWarnings([dest("linkedin")], carousel([img, img]))).toEqual([]);
    });

    it("does not warn about a LinkedIn carousel it is already blocking", () => {
        // A warning beside a block reads as if the post were going out.
        expect(destinationWarnings([dest("linkedin")], carousel([img, vid]))).toEqual([]);
    });

    it("warns that Instagram will truncate at ten", () => {
        const many = Array.from({ length: MAX_INSTAGRAM_CAROUSEL + 2 }, () => img);
        const w = destinationWarnings([dest("instagram")], carousel(many));
        expect(w).toHaveLength(1);
        expect(w[0].message).toMatch(/10 slides/);
        expect(w[0].message).toMatch(/last 2 slides/);
    });

    it("says each thing once, however many accounts are picked", () => {
        const w = destinationWarnings(
            [dest("linkedin", "li-1"), dest("linkedin", "li-2")],
            carousel([img, img, vid])
        );
        expect(w).toHaveLength(1);
    });

    it("warns about nothing on a format that is not a carousel", () => {
        expect(
            destinationWarnings([dest("linkedin")], { ...base, contentFormat: "post", attachments: [img] })
        ).toEqual([]);
    });
});
