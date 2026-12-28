import { newDesignBody } from "@/components/contents/detail/design-v3";
import { canonicalSize, designKindForContentType } from "@/components/contents/detail/media-spec";
import { ALL_CONTENT_FORMATS } from "@/shared-libs/firestore/trendly-pro/constants/content-format";
import { designKindLabel, normalizeDesignKind } from "@/components/designs/design-status";

/*
 * A design is a film, a still, or a carousel of slides, and the content type
 * is the only thing that knows which. Nothing downstream can work it out: a
 * photo post and a carousel of photos share a canvas, so 1080×1080 says
 * nothing about how many files come out.
 */
describe("designKindForContentType", () => {
    it("gives a carousel slides, a photo post a still, and a reel a film", () => {
        expect(designKindForContentType("carousel")).toBe("slides");
        expect(designKindForContentType("post")).toBe("still");
        expect(designKindForContentType("story")).toBe("still");
        expect(designKindForContentType("reel")).toBe("film");
        expect(designKindForContentType("video")).toBe("film");
    });

    /*
     * live and text have no media area at all. A design made for one is
     * exactly what it would have been before kinds existed — a film — and
     * must not become a still just because it has no video in it.
     */
    it("leaves the formats with no media as films", () => {
        expect(designKindForContentType("live")).toBe("film");
        expect(designKindForContentType("text")).toBe("film");
    });

    /*
     * Total over the enum, checked against the enum itself rather than a list
     * copied here: a format added to ContentFormatEnum with no line in the
     * switch would otherwise ship silently and only show up as a design whose
     * export path is wrong.
     */
    it("answers for every content format there is", () => {
        for (const format of ALL_CONTENT_FORMATS) {
            expect(["film", "still", "slides"]).toContain(designKindForContentType(format));
        }
    });

    /*
     * The reason this lives beside canonicalSize. The canvas and the kind are
     * two halves of one answer, and the pairing is what a reader checks: a
     * carousel on 1080×1920 is a carousel Instagram will crop.
     */
    it("agrees with the canvas it is derived alongside", () => {
        expect(canonicalSize("carousel")).toEqual({ width: 1080, height: 1080 });
        expect(designKindForContentType("carousel")).toBe("slides");
        expect(canonicalSize("reel")).toEqual({ width: 1080, height: 1920 });
        expect(designKindForContentType("reel")).toBe("film");
    });
});

/*
 * The body is what the backend stores, so the kind has to be IN it — under
 * that name. A carousel created without one is stored as a film, and the
 * first sign of it is a carousel that exports a single MP4.
 */
describe("newDesignBody carries the kind", () => {
    it("sends the kind the content type asks for", () => {
        expect(newDesignBody("carousel", "c1")).toMatchObject({ kind: "slides", width: 1080, height: 1080 });
        expect(newDesignBody("post", "c1")).toMatchObject({ kind: "still" });
        expect(newDesignBody("story", "c1")).toMatchObject({ kind: "still" });
    });

    // Explicitly, not by omission. The backend reads an absent kind as a film
    // either way; a rule with "unless it is the default" in it has a special
    // case, and the special case is the one nobody tests.
    it("says film out loud rather than leaving it out", () => {
        expect(newDesignBody("reel", "c1").kind).toBe("film");
        expect(newDesignBody("video", "c1").kind).toBe("film");
    });
});

/*
 * ⚠️ `kind` is ABSENT on every design that already exists — the field was
 * added by photos and carousels, and the backend omits it for a film. A
 * header that read the raw value would say nothing at all for every design a
 * brand currently has.
 */
describe("reading a kind off a design", () => {
    it("reads an absent kind as a film, not as nothing", () => {
        expect(normalizeDesignKind(undefined)).toBe("film");
        expect(normalizeDesignKind(null)).toBe("film");
        expect(normalizeDesignKind("")).toBe("film");
        expect(designKindLabel({})).toBe("Video");
        expect(designKindLabel(undefined)).toBe("Video");
        expect(designKindLabel(null)).toBe("Video");
    });

    it("says what the user made, not what the pipeline calls it", () => {
        expect(designKindLabel({ kind: "film" })).toBe("Video");
        expect(designKindLabel({ kind: "still" })).toBe("Photo");
        expect(designKindLabel({ kind: "slides" })).toBe("Carousel");
    });

    // A backend ahead of this build must not blank the header. Whatever the
    // string is, the design still plays as a film, which is the safe read.
    it("falls back to a film for a kind this build has never heard of", () => {
        expect(normalizeDesignKind("hologram")).toBe("film");
        expect(designKindLabel({ kind: "hologram" })).toBe("Video");
    });

    // The round trip the whole feature rests on: what the web derives for a
    // post is what the header reads back off the design it created.
    it("round-trips what newDesignBody sent", () => {
        for (const format of ALL_CONTENT_FORMATS) {
            const sent = newDesignBody(format, "c1");
            expect(normalizeDesignKind(sent.kind)).toBe(designKindForContentType(format));
        }
    });
});
