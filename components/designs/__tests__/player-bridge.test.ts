import {
    injectCommand,
    parsePlayerMessage,
    studioMessage,
} from "@/components/designs/player-bridge";

describe("studioMessage", () => {
    it("carries the marker the player's bridge checks for", () => {
        // Without `source`, the player drops the message and the film simply
        // does not move — the quietest possible failure.
        expect(studioMessage("seek", 1500).source).toBe("trendly-studio");
    });

    it("keeps seek times and element ids distinct", () => {
        expect(studioMessage("seek", 1500)).toEqual({
            source: "trendly-studio",
            type: "seek",
            timeMs: 1500,
            elementId: undefined,
        });
        expect(studioMessage("highlight", undefined, "scene-1-title")).toEqual({
            source: "trendly-studio",
            type: "highlight",
            timeMs: undefined,
            elementId: "scene-1-title",
        });
    });
});

describe("injectCommand", () => {
    it("posts to the page's own window, because a WebView has no parent", () => {
        const js = injectCommand(studioMessage("play"));
        expect(js).toContain("window.postMessage(");
        expect(js).not.toContain("window.parent");
    });

    it("sends the payload as a JSON string that survives being spliced in", () => {
        const js = injectCommand(studioMessage("seek", 2000));
        // The inner JSON.stringify produces a quoted string literal; eval-ing
        // the argument back must give the original message.
        const arg = js.slice(js.indexOf("(") + 1, js.indexOf(', "*")'));
        expect(JSON.parse(JSON.parse(arg))).toEqual({
            source: "trendly-studio",
            type: "seek",
            timeMs: 2000,
        });
    });

    it("ends in a statement, or react-native-webview warns on every call", () => {
        expect(injectCommand(studioMessage("pause")).trimEnd().endsWith("true;")).toBe(true);
    });
});

describe("parsePlayerMessage", () => {
    it("reads the object the web hands back", () => {
        const msg = parsePlayerMessage({ source: "trendly-player", type: "time", timeMs: 900 });
        expect(msg?.timeMs).toBe(900);
    });

    it("reads the string native hands back", () => {
        const msg = parsePlayerMessage(
            JSON.stringify({ source: "trendly-player", type: "select", elementId: "cup" })
        );
        expect(msg?.elementId).toBe("cup");
    });

    it("drops everything that is not the player talking", () => {
        // A page runs other scripts, and a browser extension can post into it.
        // Half-reading one of those is how a stray message becomes a seek.
        for (const raw of [
            null,
            undefined,
            "",
            "not json",
            42,
            {},
            { source: "trendly-studio", type: "seek" },
            { source: "someone-else", timeMs: 10 },
            JSON.stringify({ source: "webpackHotUpdate" }),
        ]) {
            expect(parsePlayerMessage(raw)).toBeNull();
        }
    });
});
