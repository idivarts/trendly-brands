import React, { useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";

/**
 * A Design Studio v3 film, playing, outside the studio.
 *
 * ── Why this is its own component ─────────────────────────────────────────
 * `StudioStage` also mounts the player, but everything interesting about it
 * there is the BRIDGE: one clock shared between the timeline, the layer tree
 * and the picture, driven by seek/play/pause/highlight messages. A post is
 * not editing the film — it is showing it — so none of that applies, and
 * reusing the stage would mean carrying a transport, a selection and a
 * playhead into a screen that has no use for any of them.
 *
 * What IS worth sharing is the platform split, because it is the part that
 * silently does nothing when you get it wrong: the player page is a whole
 * document, so on a phone it is a WebView rather than an iframe, and the
 * film's own controls are what the user presses either way.
 *
 * ── The player is the film before any render ──────────────────────────────
 * That is the point of showing it here. A v3 design has a playable player
 * page as soon as it is written; the MP4 only exists after a render, which
 * costs money. Waiting for the render would mean a post whose media section
 * says nothing for as long as the user declines to pay.
 *
 * The WebView import is safe in the web bundle: react-native-webview's web
 * fallback is a component that reports being unsupported, not a module that
 * throws, and the `native` branch is never taken there.
 */
interface DesignFilmFrameProps {
    /** The player page — `designV3Ref.previewUrl`. */
    previewUrl: string;
    /** Width/height of the box the film is drawn into. */
    width: number;
    height: number;
    /** For screen readers, and for the iframe's title. */
    label?: string;
}

const DesignFilmFrame: React.FC<DesignFilmFrameProps> = ({
    previewUrl,
    width,
    height,
    label = "Design preview",
}) => {
    const native = Platform.OS !== "web";
    const view = useRef<WebView | null>(null);

    return (
        <View style={[styles.box, { width, height }]} accessibilityLabel={label}>
            {native ? (
                <WebView
                    ref={view}
                    source={{ uri: previewUrl }}
                    originWhitelist={["*"]}
                    javaScriptEnabled
                    domStorageEnabled
                    allowsInlineMediaPlayback
                    // The film does not start on its own here. On a post the
                    // media section is one block among several, and a video
                    // that begins playing as the page settles is noise the
                    // user did not ask for — the studio is where you watch it.
                    mediaPlaybackRequiresUserAction
                    // The player letterboxes itself inside whatever box it
                    // gets. Scrolling it would let the user drag the film
                    // around inside its own frame.
                    scrollEnabled={false}
                    style={styles.fill}
                />
            ) : (
                React.createElement("iframe", {
                    src: previewUrl,
                    title: label,
                    style: {
                        width: "100%",
                        height: "100%",
                        border: "none",
                        display: "block",
                        background: "#000",
                    },
                })
            )}
        </View>
    );
};

const styles = StyleSheet.create({
    box: {
        // Black, not the page background: the film letterboxes itself, and a
        // white surround behind a 9:16 film in a square box reads as the film
        // having failed to load.
        backgroundColor: "#000",
        borderRadius: 12,
        overflow: "hidden",
    },
    fill: { flex: 1, backgroundColor: "#000" },
});

export default DesignFilmFrame;
