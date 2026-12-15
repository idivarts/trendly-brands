/**
 * Talking to the film, on either side of the glass.
 *
 * ── Why this is a module and not two code paths ───────────────────────────
 * The studio drives the Hyperframes player through a tiny protocol: seek,
 * play, pause, highlight out; the playhead and a selection back. On the web
 * the player is an iframe and the channel is `postMessage` across origins.
 * On a phone it is a `react-native-webview` and the channel is
 * `injectJavaScript` one way, `onMessage` the other.
 *
 * Those are different APIs carrying the *same* protocol, and the protocol is
 * the part worth getting right: a message shaped wrong fails silently, as a
 * film that does not move. So the shape lives here, tested, and each
 * transport does nothing but carry a string.
 *
 * This app has jest but no React Native renderer, so a rule written inside
 * StudioStage cannot be tested at all — the same reason `studio-panes.ts`,
 * `timeline-drag.ts` and `scene-progress.ts` exist beside their components.
 */

/** What the studio can ask the film to do. */
export type PlayerCommand = "seek" | "play" | "pause" | "hello" | "highlight";

/** A message the studio sends to the player. */
export interface StudioMessage {
    source: "trendly-studio";
    type: PlayerCommand;
    timeMs?: number;
    elementId?: string;
}

/** A message the player sends back. */
export interface PlayerMessage {
    source: "trendly-player";
    type?: string;
    timeMs?: number;
    durationMs?: number;
    paused?: boolean;
    elementId?: string;
    tag?: string;
    sceneId?: string;
    text?: string;
}

/** The outbound message, in the one shape the player's bridge accepts. */
export function studioMessage(
    type: PlayerCommand,
    timeMs?: number,
    elementId?: string
): StudioMessage {
    return { source: "trendly-studio", type, timeMs, elementId };
}

/**
 * The same message as a line of JavaScript to run inside a WebView.
 *
 * ⚠️ It posts to the page's OWN window rather than to a parent, because in a
 * WebView there is no parent — the player page is the whole document. Its
 * bridge listens on `window.addEventListener("message")` either way, and
 * skips the embedder check when it can see `window.ReactNativeWebView`.
 *
 * The payload goes as a JSON STRING. A structured clone through
 * `injectJavaScript` would have to survive being spliced into source code,
 * and a string is the one shape that does so unharmed — the player parses it
 * back. The trailing `true;` is required: react-native-webview warns when
 * injected code evaluates to an object.
 */
export function injectCommand(msg: StudioMessage): string {
    return `window.postMessage(${JSON.stringify(JSON.stringify(msg))}, "*"); true;`;
}

/**
 * A message from the player, whichever transport it came over, or null.
 *
 * Native hands back a string on `event.nativeEvent.data`; the web hands back
 * an already-structured `event.data`. Anything that is not ours — another
 * script on the page, a browser extension, the player's own internal
 * chatter — is dropped rather than half-read.
 */
export function parsePlayerMessage(raw: unknown): PlayerMessage | null {
    let data: unknown = raw;
    if (typeof data === "string") {
        try {
            data = JSON.parse(data);
        } catch {
            return null;
        }
    }
    if (!data || typeof data !== "object") return null;
    const msg = data as Partial<PlayerMessage>;
    if (msg.source !== "trendly-player") return null;
    return msg as PlayerMessage;
}
