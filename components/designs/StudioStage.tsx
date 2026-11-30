/**
 * The stage: the film in the middle, with a transport bar under it.
 *
 * ── Two sources for one picture ───────────────────────────────────────────
 * A rendered design shows its MP4 and the video owns the clock. An unrendered
 * one shows the preview frame at the playhead, and the clock is ours. The
 * transport looks the same either way on purpose — the user is scrubbing
 * *their film*, and which artefact is behind it is our problem, not theirs.
 *
 * The surround is black in both themes. That is not a theme violation but
 * what every editor does: a bright surround changes how the footage reads,
 * and the stage exists to show footage truthfully.
 */
import VideoSurface, { type VideoSurfaceHandle } from "@/components/shared/VideoSurface";
import { fs, lh } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import {
    faExpand,
    faPause,
    faPlay,
    faRepeat,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import { ResizeMode, type AVPlaybackStatus } from "expo-av";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Image,
    LayoutChangeEvent,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";

import type { DesignPreviewFrame } from "./design-status";
import { formatClock, frameAt, isPlayerEcho } from "./studio-layout";
import { selectionFrom, type Selection } from "./selection";
import {
    injectCommand,
    parsePlayerMessage,
    studioMessage,
    type PlayerCommand,
} from "./player-bridge";
import { WebView } from "react-native-webview";

export interface StudioStageProps {
    renderUrl?: string;
    /** A page that PLAYS the project live, before any render. Web only. */
    previewUrl?: string;
    /** True while the user is watching the live player rather than the file. */
    live?: boolean;
    /** The element the user picked in the player, so it can be ringed. */
    selection?: Selection | null;
    /** Told when a click in the player resolves to an element, or to none. */
    onSelectElement?: (sel: Selection | null) => void;
    posterUrl?: string;
    frames: DesignPreviewFrame[] | undefined;
    aspect: number;
    positionMs: number;
    totalMs: number;
    playing: boolean;
    busy: boolean;
    busyLabel?: string;
    loop: boolean;
    onPlayPause: () => void;
    onSeek: (ms: number) => void;
    onToggleLoop: () => void;
    onPositionFromVideo: (ms: number) => void;
}

const StudioStage: React.FC<StudioStageProps> = ({
    renderUrl,
    previewUrl,
    live,
    selection,
    onSelectElement,
    posterUrl,
    frames,
    aspect,
    positionMs,
    totalMs,
    playing,
    busy,
    busyLabel,
    loop,
    onPlayPause,
    onSeek,
    onToggleLoop,
    onPositionFromVideo,
}) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);
    const video = useRef<VideoSurfaceHandle | null>(null);

    const frame = useMemo(() => frameAt(frames, positionMs), [frames, positionMs]);

    // ── Never open on frame 0 ─────────────────────────────────────────────
    // A paused video shows its first frame, and frame 0 of these films is the
    // state BEFORE anything has animated in — for a dark design that is a
    // black rectangle, which reads as "broken" rather than "not started". The
    // authoring contract warns about exactly this ("frame 0 is the thumbnail
    // social players use").
    //
    // So the poster is a preview still from a quarter of the way in, where
    // the entrances have landed. The render's own poster wins when there is
    // one, since it came from the film itself.
    const poster = useMemo(() => {
        if (posterUrl) return posterUrl;
        const sorted = [...(frames ?? [])].sort((a, b) => a.timeMs - b.timeMs);
        if (sorted.length === 0) return undefined;
        return (frameAt(sorted, totalMs * 0.25) ?? sorted[Math.min(1, sorted.length - 1)]).url;
    }, [posterUrl, frames, totalMs]);

    // ── Fit the film inside the pane, in BOTH directions ──────────────────
    // `aspectRatio` with maxWidth/maxHeight is not a fit: flex gives the box
    // the full width and the aspect ratio then decides a height, which for a
    // 9:16 film in a wide pane is far taller than the pane — the picture
    // overflows and the transport is pushed off the bottom. Measuring and
    // computing is the only version that works for both portrait and
    // landscape without knowing which it is.
    const [stage, setStage] = useState({ width: 0, height: 0 });
    const onStageLayout = useCallback((e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        setStage({ width, height });
    }, []);

    const frameSize = useMemo(() => {
        const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 9 / 16;
        if (stage.width <= 0 || stage.height <= 0) return { width: 0, height: 0 };
        const byWidth = { width: stage.width, height: stage.width / safeAspect };
        return byWidth.height <= stage.height
            ? byWidth
            : { width: stage.height * safeAspect, height: stage.height };
    }, [aspect, stage.width, stage.height]);

    // The video is the clock when there is one, so the transport cannot drift
    // from the picture.
    const onStatus = useCallback(
        (status: AVPlaybackStatus) => {
            if (!status.isLoaded) return;
            onPositionFromVideo(status.positionMillis ?? 0);
        },
        [onPositionFromVideo]
    );

    // Measured, not read off the DOM node. `offsetWidth` exists only on RN
    // web, so a scrub built on it silently does nothing on a phone.
    const [scrubWidth, setScrubWidth] = useState(0);
    const onScrubLayout = useCallback((e: LayoutChangeEvent) => {
        setScrubWidth(e.nativeEvent.layout.width);
    }, []);

    const seekFromX = useCallback(
        (x: number) => {
            if (scrubWidth <= 0 || totalMs <= 0) return;
            const ms = Math.round(Math.min(Math.max(x / scrubWidth, 0), 1) * totalMs);
            onSeek(ms);
            void video.current?.setPositionAsync(ms).catch(() => undefined);
        },
        [scrubWidth, totalMs, onSeek]
    );

    // One source of truth for "the player is up", used both to mount it and
    // to stand our own transport down.
    const liveActive = !!live && !!previewUrl;

    // ── Driving the film across the frame ─────────────────────────────────
    // The player is served from the CDN and the app is not, so its seek() is
    // out of reach: a click in the Layers panel or on the timeline moved our
    // playhead and left the film where it was. player.html carries a small
    // bridge (pkg/hfproject/player.go) and this is the other end of it.
    const playerFrame = useRef<HTMLIFrameElement | null>(null);

    // ── The same protocol over a second transport ───────────────────────
    // On a phone the player is not an iframe on another origin, it is a
    // WebView showing the whole page — so there is no contentWindow to post
    // into and no parent to post back from. react-native-webview gives us
    // injectJavaScript one way and onMessage the other, carrying exactly
    // the messages the web path carries. See player-bridge.ts, and
    // pkg/hfproject/player.go, whose bridge used to refuse to install at all
    // when it could not see a parent frame.
    const playerView = useRef<WebView | null>(null);
    const native = Platform.OS !== "web";

    // The last position the PLAYER told us. Without it, echoing that position
    // back as a seek would fight the film's own clock on every tick.
    const fromPlayer = useRef<number | null>(null);

    const postToPlayer = useCallback(
        (type: PlayerCommand, timeMs?: number, elementId?: string) => {
            if (!previewUrl) return;
            const msg = studioMessage(type, timeMs, elementId);
            if (native) {
                playerView.current?.injectJavaScript(injectCommand(msg));
                return;
            }
            const frame = playerFrame.current;
            if (!frame?.contentWindow) return;
            try {
                frame.contentWindow.postMessage(msg, new URL(previewUrl).origin);
            } catch {
                // A malformed previewUrl is not worth failing the stage over.
            }
        },
        [previewUrl, native]
    );

    // What a message from the player means, once — both transports land
    // here, so a change to the protocol cannot be half-applied.
    const onPlayerMessage = useCallback(
        (raw: unknown) => {
            const d = parsePlayerMessage(raw);
            if (!d) return;
            // A click arrives on the same channel as the clock. Resolved
            // here rather than in the screen so there is one place that
            // knows what the player's messages mean.
            if (d.type === "select") {
                onSelectElement?.(selectionFrom(d));
                return;
            }
            if (typeof d.timeMs !== "number") return;
            fromPlayer.current = d.timeMs;
            onPositionFromVideo(d.timeMs);
        },
        [onSelectElement, onPositionFromVideo]
    );

    // The playhead coming back, so the timeline follows the film.
    useEffect(() => {
        // Web only: native receives the same messages through the WebView's
        // onMessage prop, below.
        if (native || !liveActive) return;
        if (typeof window === "undefined" || !window.addEventListener) return;
        const onMessage = (e: MessageEvent) => onPlayerMessage(e.data);
        window.addEventListener("message", onMessage);
        return () => window.removeEventListener("message", onMessage);
    }, [native, liveActive, onPlayerMessage]);

    // The ring follows the selection, including when it is cleared — a
    // ring left behind after the user clicked away is worse than none.
    useEffect(() => {
        if (!liveActive) return;
        postToPlayer("highlight", undefined, selection?.elementId ?? "");
    }, [liveActive, selection, postToPlayer]);

    // Seeks going out. Only the ones that did NOT come from the player: its
    // own ticks arrive here as a changed positionMs and must not bounce back.
    useEffect(() => {
        if (!liveActive) return;
        if (isPlayerEcho(fromPlayer.current, positionMs)) return;
        postToPlayer("seek", positionMs);
    }, [liveActive, positionMs, postToPlayer]);

    const progress: `${number}%` = `${totalMs > 0 ? Math.min(Math.max(positionMs / totalMs, 0), 1) * 100 : 0}%`;

    return (
        <View style={styles.root}>
            <View style={styles.stageArea} onLayout={onStageLayout}>
                {/* ── The live film, in an iframe ───────────────────────
                    Hyperframes' own player over the project's own HTML, so
                    this is the composition itself rather than a recording of
                    it: scrubbing costs nothing and needs no render.

                    It fills the stage directly rather than going through the
                    measured frame below. The player letterboxes the film
                    itself, and the frame is 0×0 until onLayout has fired —
                    which left the iframe present in the DOM and invisible.

                    Both platforms, since Phase 17b: an iframe on the web
                    and a WebView on a phone, over the same URL and the same
                    bridge. The WebView import is safe in the web bundle —
                    react-native-webview's fallback is a component that says
                    it is unsupported, not a module that throws, and `native`
                    means it is never rendered there. */}
                {liveActive && native ? (
                    <View style={styles.liveFill}>
                        {/* The same page the web shows in an iframe, in the
                            one container a phone has for it. The player's
                            own bridge posts back through
                            window.ReactNativeWebView — see player-bridge.ts
                            and pkg/hfproject/player.go. */}
                        <WebView
                            ref={playerView}
                            source={{ uri: previewUrl as string }}
                            originWhitelist={["*"]}
                            javaScriptEnabled
                            domStorageEnabled
                            allowsInlineMediaPlayback
                            mediaPlaybackRequiresUserAction={false}
                            scrollEnabled={false}
                            // The film letterboxes itself; a white flash
                            // behind it while 776 KB of player loads reads
                            // as a broken page.
                            style={styles.liveWeb}
                            // Everything the film needs to agree with the
                            // studio it just appeared inside. `hello` alone
                            // left a design opened at 00:03 playing from
                            // zero, and a selected element with no ring:
                            // the seek and highlight effects only fire on a
                            // CHANGE, and the open is not one.
                            onLoadEnd={() => {
                                postToPlayer("hello");
                                if (positionMs > 0) postToPlayer("seek", positionMs);
                                if (selection?.elementId) {
                                    postToPlayer("highlight", undefined, selection.elementId);
                                }
                            }}
                            onMessage={(e) => onPlayerMessage(e.nativeEvent.data)}
                        />
                    </View>
                ) : liveActive ? (
                    <View style={styles.liveFill}>
                        {React.createElement("iframe", {
                            ref: playerFrame,
                            onLoad: () => postToPlayer("hello"),
                            src: previewUrl,
                            style: {
                                width: "100%",
                                height: "100%",
                                border: "none",
                                display: "block",
                                background: "#000",
                            },
                            title: "Live preview",
                            allow: "autoplay",
                        })}
                    </View>
                ) : (
                <View style={[styles.frame, frameSize]}>
                    {renderUrl ? (
                        <VideoSurface
                            ref={video}
                            source={{ uri: renderUrl }}
                            isLooping={loop}
                            shouldPlay={playing}
                            resizeMode={ResizeMode.CONTAIN}
                            usePoster={!!poster}
                            posterSource={poster ? { uri: poster } : undefined}
                            onPlaybackStatusUpdate={onStatus}
                            style={styles.video}
                        />
                    ) : frame ? (
                        <Image source={{ uri: frame.url }} style={styles.video} resizeMode="contain" />
                    ) : (
                        <View style={styles.blank}>
                            {busy && <ActivityIndicator color={colors.white} />}
                            <Text style={styles.blankText}>
                                {busyLabel ?? "Nothing to show yet"}
                            </Text>
                        </View>
                    )}
                </View>
                )}
            </View>

            {/* ── One transport at a time ───────────────────────────────
                The live player draws its own controls inside the iframe, and
                every control below drives the <Video> element — which is not
                even mounted while the player is up. Showing both gave the
                stage two play buttons side by side, of which ours was the
                dead one.

                Hiding ours is the honest half of the fix: the player's
                controls work. Driving the player from this bar instead means
                talking to it across the frame, which is Phase 9's job. */}
            {!liveActive && (
            <View style={styles.transport}>
                <Pressable
                    onPress={onPlayPause}
                    disabled={!renderUrl}
                    style={({ pressed }) => [
                        styles.playBtn,
                        (pressed || !renderUrl) && styles.dim,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={playing ? "Pause" : "Play"}
                >
                    <FontAwesomeIcon
                        icon={playing ? faPause : faPlay}
                        size={12}
                        color={colors.white}
                    />
                </Pressable>

                <Text style={styles.clock}>
                    {formatClock(positionMs)} / {formatClock(totalMs)}
                </Text>

                <Pressable
                    style={styles.scrub}
                    onLayout={onScrubLayout}
                    onPress={(e) => seekFromX(e.nativeEvent.locationX)}
                    accessibilityRole="adjustable"
                    accessibilityLabel="Scrub"
                >
                    <View style={styles.scrubTrack}>
                        <View style={[styles.scrubFill, { width: progress }]} />
                    </View>
                </Pressable>

                <Pressable
                    onPress={onToggleLoop}
                    style={({ pressed }) => [styles.iconBtn, pressed && styles.dim]}
                    accessibilityRole="button"
                    accessibilityLabel={loop ? "Looping" : "Not looping"}
                >
                    <FontAwesomeIcon
                        icon={faRepeat}
                        size={12}
                        color={loop ? colors.green : withAlpha(colors.white, 0.6)}
                    />
                </Pressable>

                <Pressable
                    onPress={() => void video.current?.presentFullscreenPlayer?.().catch(() => undefined)}
                    disabled={!renderUrl}
                    style={({ pressed }) => [styles.iconBtn, (pressed || !renderUrl) && styles.dim]}
                    accessibilityRole="button"
                    accessibilityLabel="Fullscreen"
                >
                    <FontAwesomeIcon icon={faExpand} size={12} color={withAlpha(colors.white, 0.6)} />
                </Pressable>
            </View>
            )}
        </View>
    );
};

export default StudioStage;

function useStyles(colors: ReturnType<typeof Colors>) {
    return useMemo(
        () =>
            StyleSheet.create({
                root: { flex: 1, backgroundColor: colors.black },
                stageArea: {
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 16,
                },
                frame: {
                    borderRadius: 10,
                    overflow: "hidden",
                    backgroundColor: withAlpha(colors.white, 0.04),
                },
                video: { width: "100%", height: "100%" },
                liveFill: { width: "100%", height: "100%" },
                // Black, not transparent: the film letterboxes itself, and
                // a white flash behind it while 776 KB of player loads
                // reads as a broken page rather than a loading one.
                liveWeb: { width: "100%", height: "100%", backgroundColor: "#000" },
                blank: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
                blankText: {
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    color: withAlpha(colors.white, 0.55),
                },
                transport: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    backgroundColor: withAlpha(colors.white, 0.05),
                },
                playBtn: {
                    width: 28,
                    height: 28,
                    borderRadius: 14,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: withAlpha(colors.white, 0.14),
                },
                iconBtn: {
                    width: 26,
                    height: 26,
                    alignItems: "center",
                    justifyContent: "center",
                },
                dim: { opacity: 0.45 },
                clock: {
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    color: withAlpha(colors.white, 0.75),
                    minWidth: 72,
                },
                scrub: { flex: 1, height: 20, justifyContent: "center" },
                scrubTrack: {
                    height: 3,
                    borderRadius: 2,
                    backgroundColor: withAlpha(colors.white, 0.18),
                    overflow: "hidden",
                },
                scrubFill: { height: 3, backgroundColor: colors.green },
            }),
        [colors]
    );
}
