/**
 * The media lane model is what makes the Media Stage's two creation surfaces
 * mutually exclusive, so these cases pin down the rules the UI relies on: a
 * lane always needs evidence, the film outranks attachments, and a post left
 * behind by v2 still reads as something.
 */
import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import {
    clearLabelFor,
    laneIsReversible,
    lanesFor,
    resolveMediaLane,
} from "../media-lane";
import { previewAspect } from "../media-spec";

const image: Attachment = { type: "image", imageUrl: "https://example.test/a.png" };
const video: Attachment = { type: "video", playUrl: "https://example.test/a.mp4" };

describe("resolveMediaLane", () => {
    it("claims no lane for a content with nothing in it", () => {
        expect(resolveMediaLane({ attachments: [] })).toBeNull();
    });

    it("reads a film as the design lane", () => {
        expect(
            resolveMediaLane({ attachments: [], designV3Ref: { designId: "d1", previewUrl: "p" } })
        ).toBe("design");
    });

    it("claims the lane on the id alone, before the film has been written", () => {
        // The design is linked the moment it is created and the AI takes a
        // minute to write it. Requiring a player here reads that minute as
        // "no media" and offers the lane chooser to a user who has just
        // chosen — asking them how to make the media they are already making.
        expect(resolveMediaLane({ attachments: [], designV3Ref: { designId: "d1" } })).toBe("design");
    });

    it("prefers the film over its own render", () => {
        // A rendered film has both: the render IS the attachment. It has to
        // stay editable in the Studio rather than reading as a file.
        expect(
            resolveMediaLane({ attachments: [video], designV3Ref: { designId: "d1" } })
        ).toBe("design");
    });

    it("reads attachments as an upload", () => {
        expect(resolveMediaLane({ attachments: [image] })).toBe("upload");
    });

    // ── What v2 left behind ──────────────────────────────────────────────
    // `designRef` and `compositionRef` are no longer read, and are no longer
    // even in the args. A post made by v2 keeps the render it produced, in
    // `attachments`, so it still previews and still publishes — as an upload,
    // because that is now what it is: a file with no editor behind it.
    it("still shows a v2 post's media, as an upload", () => {
        expect(
            resolveMediaLane({ attachments: [image], source: "ai" } as never)
        ).toBe("upload");
    });

    it("reads an unrendered v2 post as empty, which is the honest answer", () => {
        // Nothing could turn it into media any more: the editor that would
        // have rendered it is gone.
        expect(resolveMediaLane({ attachments: [], source: "ai" } as never)).toBeNull();
    });

    it("ignores `source` entirely", () => {
        // It records how media was made, and both surfaces it could name are
        // gone. What is left is a pointer or a file.
        for (const source of ["ai", "ai-image", "upload", "canva"] as const) {
            expect(resolveMediaLane({ attachments: [], source })).toBeNull();
            expect(resolveMediaLane({ attachments: [image], source })).toBe("upload");
        }
    });
});

describe("lanesFor", () => {
    it("offers both lanes to every type that has media", () => {
        for (const t of ["reel", "video", "post", "carousel", "story"] as const) {
            expect(lanesFor(t)).toEqual(["design", "upload"]);
        }
    });

    it("offers nothing for the types that have no media area", () => {
        expect(lanesFor("live")).toEqual([]);
        expect(lanesFor("text")).toEqual([]);
    });
});

describe("clearLabelFor", () => {
    it("says unlink, not delete, for a film", () => {
        // The design outlives the post it was made for.
        expect(clearLabelFor("design", "reel")).toBe("Take it off this post");
    });

    it("names the thing being removed, per type, for an upload", () => {
        expect(clearLabelFor("upload", "reel")).toBe("Remove video");
        expect(clearLabelFor("upload", "post")).toBe("Remove image");
        expect(clearLabelFor("upload", "carousel")).toBe("Remove all slides");
    });
});

describe("previewAspect", () => {
    it("is portrait for the 9:16 formats", () => {
        expect(previewAspect("reel")).toBeCloseTo(0.5625);
        expect(previewAspect("story")).toBeCloseTo(0.5625);
    });

    it("is landscape for long-form video", () => {
        expect(previewAspect("video")).toBeCloseTo(16 / 9);
    });

    it("is square for feed images, using the canonical ratio", () => {
        expect(previewAspect("post")).toBe(1);
        expect(previewAspect("carousel")).toBe(1);
    });

    it("falls back to square for the types with no ratio", () => {
        expect(previewAspect("live")).toBe(1);
        expect(previewAspect("text")).toBe(1);
    });
});

describe("laneIsReversible", () => {
    it("lets an empty post change its mind", () => {
        expect(laneIsReversible({ hasMedia: false })).toBe(true);
    });

    it("is a fact, not a preference, once there is work in the post", () => {
        expect(laneIsReversible({ hasMedia: true })).toBe(false);
        expect(laneIsReversible({ hasMedia: false, readOnly: true })).toBe(false);
    });

    // The one that bit. An unrendered film has NO attachments, so an
    // attachment count reads a whole film as an empty post and leaves "Upload
    // your own" live beside it. The upload then lands on `attachments` — what
    // the publish pipeline reads — while the stage goes on showing the film,
    // so the post publishes a file the page never showed.
    it("counts a film, which has no attachments until it is rendered", () => {
        expect(laneIsReversible({ hasMedia: false, designV3Ref: { designId: "d1" } })).toBe(false);
        expect(
            laneIsReversible({ hasMedia: false, designV3Ref: { designId: "d1", previewUrl: "p" } })
        ).toBe(false);
    });
});
