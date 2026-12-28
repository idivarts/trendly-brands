import {
    designMediaToShow,
    urlLooksLikeAnImage,
} from "@/components/contents/detail/design-v3";

const PNG = "https://cdn.example.com/design-renders/b/d/1798-abc.png";
const MP4 = "https://cdn.example.com/design-renders/b/d/1798-abc.mp4";
const PLAYER = "https://cdn.example.com/design-projects/b/d/v1/play.html";

const img = (u: string) => ({ type: "image", imageUrl: u });
const vid = (u: string) => ({ type: "video", playUrl: u });

describe("designMediaToShow", () => {
    it("a still draws a PHOTO, never a video element", () => {
        // The regression this function exists for: a <video> at a PNG fails
        // with MediaError 4 and shows the user nothing at all.
        expect(designMediaToShow({ renderUrl: PNG }, [img(PNG)], false)).toEqual({
            kind: "photo",
            url: PNG,
        });
    });

    it("a still whose attachments have not been written yet still draws a photo", () => {
        // The backstop. Without it the render-landed/attachments-pending
        // window draws the broken player again.
        expect(designMediaToShow({ renderUrl: PNG }, [], false)).toEqual({
            kind: "photo",
            url: PNG,
        });
    });

    it("a carousel draws its SLIDES, not one file called the film", () => {
        const five = [img(PNG), vid(MP4), img(PNG), vid(MP4), img(PNG)];
        expect(designMediaToShow({ renderUrl: MP4 }, five, true)).toEqual({ kind: "slides" });
    });

    it("a carousel with one slide so far still draws the strip", () => {
        expect(designMediaToShow({ renderUrl: PNG }, [img(PNG)], true)).toEqual({
            kind: "slides",
        });
    });

    it("a film is unchanged — the render wins over the player", () => {
        expect(designMediaToShow({ renderUrl: MP4, previewUrl: PLAYER }, [vid(MP4)], false)).toEqual(
            { kind: "render", url: MP4 }
        );
    });

    it("no render yet falls back to the player, as before", () => {
        expect(designMediaToShow({ previewUrl: PLAYER }, [], false)).toEqual({
            kind: "player",
            url: PLAYER,
        });
    });

    it("an empty design shows nothing", () => {
        expect(designMediaToShow({}, [], false)).toEqual({ kind: "nothing" });
        expect(designMediaToShow(null, null, true)).toEqual({ kind: "nothing" });
    });

    it("an attachment with no URL at all is not media", () => {
        // Same trap the publish gate has: an attachment typed "video" whose
        // playUrl has not landed would otherwise count as a slide.
        expect(designMediaToShow({ previewUrl: PLAYER }, [{ type: "video" }], true)).toEqual({
            kind: "player",
            url: PLAYER,
        });
    });

    it("type lies; the URL decides", () => {
        // Typed "image" but the only URL is a playUrl: it is a video.
        expect(
            designMediaToShow({}, [{ type: "image", playUrl: MP4 }], false)
        ).toEqual({ kind: "render", url: MP4 });
    });

    it("urlLooksLikeAnImage reads the extension past a query string", () => {
        expect(urlLooksLikeAnImage(PNG)).toBe(true);
        expect(urlLooksLikeAnImage(PNG + "?v=2")).toBe(true);
        expect(urlLooksLikeAnImage(MP4)).toBe(false);
        expect(urlLooksLikeAnImage(undefined)).toBe(false);
        // A film whose name merely contains "png" is not an image.
        expect(urlLooksLikeAnImage("https://x/my-png-film.mp4")).toBe(false);
    });
});
