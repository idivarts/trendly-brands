import {
    acceptedAssetKinds,
    aspectError,
    MEDIA_SPEC,
    pickerMediaType,
    remainingAssetSlots,
} from "../media-spec";

/**
 * A carousel may hold video slides, and it stops at ten.
 *
 * Both rules fail SILENTLY where they are not held. The picker one is the
 * worse of the two: `pickMediaMulti(spec.kind === "video" ? "video" : "image")`
 * reads "image" for a carousel, so the native gallery would not even SHOW a
 * video file — and nothing anywhere said why, because from the UI's side
 * nothing had gone wrong. The cap is the same shape of failure one step
 * later: Instagram publishes the first ten children and ignores the rest
 * without comment, so an eleventh slide is one the user arranged, looked at,
 * and never published.
 */

describe("a carousel takes images and videos", () => {
    it("offers the picker both kinds", () => {
        expect(pickerMediaType("carousel")).toBe("all");
        expect(acceptedAssetKinds("carousel")).toEqual(["image", "video"]);
    });

    // ⚠️ Every OTHER type stays single-medium. A reel that started accepting
    // images, or a photo post that started accepting video, would be this
    // change leaking — and would publish as something the platform refuses.
    it.each([
        ["reel", "video"],
        ["video", "video"],
        ["post", "image"],
        ["story", "image"],
    ] as const)("keeps %s to %s only", (type, kind) => {
        expect(pickerMediaType(type)).toBe(kind);
        expect(acceptedAssetKinds(type)).toEqual([kind]);
    });

    // `kind` still reads "image" for a carousel on purpose: it drives the
    // section label, the nouns and the aspect message, and "image" is the
    // right word for what a carousel mostly is. `mixedMedia` is the separate
    // question — may a video go in a slot — and conflating the two is what
    // shut the picker in the first place.
    it("leaves the carousel's canonical medium alone", () => {
        expect(MEDIA_SPEC.carousel.kind).toBe("image");
        expect(MEDIA_SPEC.carousel.mixedMedia).toBe(true);
    });

    // Instagram crops every child to the FIRST one's aspect ratio, so a video
    // slide is held to the same range as a photograph. A 9:16 clip among 1:1
    // photographs is not a tall slide, it is a cropped one.
    it("holds a video slide to the carousel's own aspect range", () => {
        expect(aspectError("carousel", 1080, 1920, "video")).not.toBeNull();
        expect(aspectError("carousel", 1080, 1080, "video")).toBeNull();
    });

    // ⚠️ The message has to name what was actually picked. `spec.kind` is
    // "image" for a carousel, so a rejected clip read "That image is 9:16" —
    // about a video.
    it("names a rejected video a video", () => {
        expect(aspectError("carousel", 1080, 1920, "video")).toMatch(/^That video is/);
        expect(aspectError("carousel", 1080, 1920, "image")).toMatch(/^That image is/);
        // Omitted elsewhere, where the type has one medium and `kind` is it.
        expect(aspectError("reel", 1080, 1080)).toMatch(/^That video is/);
    });
});

describe("a carousel stops at ten slides", () => {
    it("counts what is left, not what is there", () => {
        expect(remainingAssetSlots("carousel", 0)).toBe(10);
        expect(remainingAssetSlots("carousel", 7)).toBe(3);
        expect(remainingAssetSlots("carousel", 10)).toBe(0);
    });

    // Never negative: the count is handed to the picker as a selection limit,
    // and a negative limit is one the native picker reads as "no limit" —
    // turning a full carousel into an unbounded one.
    it("never goes below zero", () => {
        expect(remainingAssetSlots("carousel", 14)).toBe(0);
    });

    // ⚠️ Infinity, not a large number and not 0. The caller passes 0 to the
    // picker to mean "unlimited", so a type with no cap must be DISTINGUISHABLE
    // from a full carousel — which also computes 0.
    it("leaves uncapped types uncapped", () => {
        expect(remainingAssetSlots("reel", 3)).toBe(Number.POSITIVE_INFINITY);
        expect(remainingAssetSlots("post", 99)).toBe(Number.POSITIVE_INFINITY);
    });

    // Mirrors MaxInstagramCarousel in the backend's publishing/carousel.go and
    // MaxCarouselSlides in design/exports_still.go. Three copies of one number,
    // because the app, the export planner and the publisher each enforce it at
    // a different moment; this pins the one the user meets first.
    it("agrees with the backend on ten", () => {
        expect(MEDIA_SPEC.carousel.maxAssets).toBe(10);
    });
});
