import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import {
    contentPublishGates,
    destinationBlockMap,
    destinationReadiness,
    destinationWarnings,
    effectiveForDestination,
    MAX_INSTAGRAM_CAROUSEL,
    missingMediaFor,
    readyDestinations,
    waitingOnSentence,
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

// ─── Per-platform cuts ────────────────────────────────────────────────────────
// Readiness stopped being one answer: a cut's films land on that platform's
// variation, so Instagram can be ready on its 9:16 film while YouTube waits on
// its 16:9 — and the post can still go out to the ready ones.

describe("readiness with per-platform cuts", () => {
    const dest = (platform: any, id = platform) => ({ socialAccountId: id, platform });
    const igFilm: Attachment = { type: "video", playUrl: "https://x/ig-9x16.mp4" };

    /** A reel whose MASTER never rendered, with Instagram's own cut attached. */
    const igOnly = {
        ...base,
        contentFormat: "reel" as const,
        attachments: [] as Attachment[],
        designRenderState: "never" as const,
        variations: [
            {
                platform: "instagram" as const,
                attachments: [igFilm],
                overriddenFields: ["attachments" as const],
            },
        ],
    };

    it("stops refusing the whole post when one platform has its own film", () => {
        // Without a cut this is "Render your film before publishing" and the
        // modal never opens — which would refuse a publish the backend makes.
        expect(contentPublishGates({ ...igOnly, variations: [] })).toHaveLength(1);
        expect(contentPublishGates(igOnly)).toEqual([]);
    });

    it("still refuses the post when nothing anywhere has media", () => {
        expect(
            contentPublishGates({
                ...igOnly,
                variations: [{ platform: "instagram", overriddenFields: [] }],
            })
        ).toHaveLength(1);
    });

    it("sends each destination its OWN film and blocks the one still waiting", () => {
        const r = destinationReadiness([dest("instagram"), dest("youtube")], {}, igOnly);
        expect(r[0].ready).toBe(true);
        expect(r[0].mediaOrigin).toBe("own");
        expect(r[1].ready).toBe(false);
        // Named by the ROOT cause rather than by the symptom: YouTube has no
        // video because the film was never rendered, and "render your film" is
        // the action, where "add a video" would send the user to an upload
        // button they do not need.
        expect(r[1].reason).toMatch(/not rendered/i);
        // YouTube inherits the (empty) generic media rather than having its own.
        expect(r[1].mediaOrigin).toBe("generic");
    });

    it("says plainly what the ones that cannot go out are waiting on", () => {
        const r = destinationReadiness([dest("instagram"), dest("youtube")], {}, igOnly);
        expect(waitingOnSentence(r)).toBe("YouTube: film not rendered");
        expect(waitingOnSentence(r.slice(0, 1))).toBe("");
    });

    it("groups two accounts waiting on the same thing into one fact", () => {
        const r = destinationReadiness(
            [dest("youtube", "yt-1"), dest("youtube", "yt-2"), dest("instagram")],
            {},
            igOnly
        );
        expect(waitingOnSentence(r)).toBe("YouTube: film not rendered");
    });

    it("hands back exactly the destinations that can go out now", () => {
        const picked = [dest("instagram"), dest("youtube")];
        expect(readyDestinations(picked, {}, igOnly).map((d) => d.platform)).toEqual(["instagram"]);
    });

    it("reads a platform's own caption as its own, and an inherited one as the post's", () => {
        const r = destinationReadiness([dest("instagram"), dest("youtube")], {}, {
            ...igOnly,
            variations: [
                {
                    platform: "instagram",
                    attachments: [igFilm],
                    caption: "written for instagram",
                    overriddenFields: ["attachments", "caption"],
                },
            ],
        });
        expect(r[0].captionOrigin).toBe("own");
        expect(r[1].captionOrigin).toBe("generic");
    });

    it("lets a platform with its own caption publish when the generic one is empty", () => {
        const noGenericCaption = {
            ...base,
            caption: "",
            contentFormat: "reel" as const,
            attachments: [vid],
            variations: [
                {
                    platform: "instagram" as const,
                    caption: "written for instagram",
                    overriddenFields: ["caption" as const],
                },
            ],
        };
        // The modal opens...
        expect(contentPublishGates(noGenericCaption)).toEqual([]);
        // ...Instagram goes out on its own words, and the platform still
        // relying on the empty generic caption is named rather than silently
        // posting a bare video.
        const r = destinationReadiness([dest("instagram"), dest("facebook")], {}, noGenericCaption);
        expect(r[0].ready).toBe(true);
        expect(r[1].ready).toBe(false);
        expect(r[1].reason).toMatch(/caption/i);
    });

    it("takes a platform's options wholesale, never merged with the generic ones", () => {
        // What the backend's EffectiveForPlatform does. A variation carrying a
        // subreddit and no YouTube title must NOT inherit the generic title, or
        // the gate passes a destination the publisher then refuses.
        const own = effectiveForDestination(
            "youtube",
            {
                ...base,
                contentFormat: "video",
                attachments: [vid],
                variations: [
                    {
                        platform: "youtube",
                        overriddenFields: [],
                        platformOptions: { youtubePrivacy: "unlisted" },
                    },
                ],
            },
            { youtubeTitle: "the generic title" }
        );
        expect(own.platformOptions.youtubeTitle).toBeUndefined();
        expect(own.platformOptions.youtubePrivacy).toBe("unlisted");
    });

    it("counts a carousel warning on the slides THAT platform is getting", () => {
        // Counted on the generic post's slides this would name slide 2; the
        // film LinkedIn is actually getting has its video third.
        const w = destinationWarnings([dest("linkedin")], {
            ...base,
            contentFormat: "carousel",
            attachments: [img, vid, img],
            variations: [
                {
                    platform: "linkedin",
                    attachments: [img, img, vid],
                    overriddenFields: ["attachments"],
                },
            ],
        });
        expect(w[0].message).toMatch(/slide 3/);
    });

    it("behaves exactly as before for a post with no variations at all", () => {
        const plain = { ...base, contentFormat: "video" as const, attachments: [vid] };
        expect(contentPublishGates(plain)).toEqual([]);
        const r = destinationReadiness([dest("youtube")], { youtubeTitle: "T" }, plain);
        expect(r[0]).toMatchObject({ ready: true, mediaOrigin: "generic", captionOrigin: "generic" });
    });
});

describe("missingMediaFor", () => {
    it("asks the same question of one destination's files as the content tier does", () => {
        expect(missingMediaFor("post", [])).toMatch(/image/i);
        expect(missingMediaFor("post", [img])).toBeNull();
        expect(missingMediaFor("reel", [img])).toMatch(/video/i);
        expect(missingMediaFor("reel", [vid])).toBeNull();
        expect(missingMediaFor("carousel", [img])).toMatch(/2 slides/);
        expect(missingMediaFor("carousel", [img, vid])).toBeNull();
    });

    it("asks nothing of a text post or a live, which have no media", () => {
        expect(missingMediaFor("text", [])).toBeNull();
        expect(missingMediaFor("live", [])).toBeNull();
    });
});

describe("a platform still on the generic film inherits its problem", () => {
    const dest = (platform: any, id = platform) => ({ socialAccountId: id, platform });
    const igFilm: Attachment = { type: "video", playUrl: "https://x/ig.mp4" };

    /** The master rendered, then the film was edited; Instagram re-cut, YouTube did not. */
    const staleMaster = {
        ...base,
        contentFormat: "reel" as const,
        attachments: [vid],
        designRenderState: "stale" as const,
        variations: [
            {
                platform: "instagram" as const,
                attachments: [igFilm],
                overriddenFields: ["attachments" as const],
            },
        ],
    };

    it("blocks the inheriting destination and lets the re-cut one through", () => {
        // The content gate stood down, so the protection has to be here or a
        // stale film publishes in silence.
        expect(contentPublishGates(staleMaster)).toEqual([]);
        const r = destinationReadiness([dest("instagram"), dest("youtube")], { youtubeTitle: "T" }, staleMaster);
        expect(r[0].ready).toBe(true);
        expect(r[1].ready).toBe(false);
        expect(r[1].reason).toMatch(/changed since/i);
    });

    it("blocks an inheriting destination when the master never rendered", () => {
        const r = destinationReadiness([dest("youtube")], { youtubeTitle: "T" }, {
            ...staleMaster,
            designRenderState: "never",
        });
        expect(r[0].reason).toMatch(/not rendered/i);
    });
});
