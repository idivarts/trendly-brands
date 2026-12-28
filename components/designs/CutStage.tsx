/**
 * CutStage — the canvas for a platform cut.
 *
 * ── Why a cut does not get StudioStage ────────────────────────────────────
 * StudioStage mounts the live player, scrubs preview frames and drives one
 * transport over the whole film. All three belong to index.html: the player
 * page, the preview frames and the parsed timeline are produced for the
 * design's own root document, and a cut is a SIBLING root the web renders none
 * of. Mounting the master's player under a cut's name would be the worst
 * available outcome — a canvas that looks right and is showing a different
 * film.
 *
 * So a cut shows what honestly exists for it, in that order: its own rendered
 * file, its slides, the frame snapshotted when it was made, or a sentence
 * saying why there is nothing yet. Its safe-zone warnings are named here, and
 * so is the one thing a person needs to know to edit it — that the chat lands
 * a change in the master unless the message names this cut.
 */
import { fs, lh } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import { faCommentDots, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import VideoSurface from "@/components/shared/VideoSurface";
import { ResizeMode } from "expo-av";
import React, { useMemo } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { cutCanvasLabel, cutChatNote, cutMedia, type CutChip } from "./design-cuts";
import type { IDesignExport } from "@/shared-libs/firestore/trendly-pro/models/design-v3";

/** Tallest a cut preview may get, matching the content page's media stage. */
const MAX_H = 420;

export interface CutStageProps {
    chip: CutChip;
    /** The design's whole export list — filtered to this cut inside. */
    exports?: IDesignExport[];
}

const CutStage: React.FC<CutStageProps> = ({ chip, exports }) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);

    const media = useMemo(() => cutMedia(chip, exports), [chip, exports]);
    const aspect = chip.width && chip.height ? chip.width / chip.height : 9 / 16;
    const h = MAX_H;
    const w = Math.max(h * aspect, 0);
    const note = cutChatNote(chip);

    return (
        <View style={styles.wrap}>
            <View style={styles.canvasWrap}>
                {media.kind === "film" ? (
                    <View style={[styles.canvas, { width: w, height: h }]}>
                        <VideoSurface
                            source={{ uri: media.url }}
                            style={styles.fill}
                            resizeMode={ResizeMode.CONTAIN}
                            shouldPlay={false}
                            useNativeControls
                            posterSource={media.posterUrl ? { uri: media.posterUrl } : undefined}
                        />
                    </View>
                ) : media.kind === "slides" ? (
                    /* Every slide, in publish order. One tile and a count would
                       hide the other slides' work, and the order is the thing
                       most worth being able to check. */
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.strip}
                    >
                        {media.urls.map((url, i) => (
                            <View key={`${i}-${url}`} style={styles.slide}>
                                <Image
                                    source={{ uri: url }}
                                    style={styles.fill}
                                    resizeMode="contain"
                                    accessibilityLabel={`Slide ${i + 1} of ${chip.name}`}
                                />
                                <Text style={styles.slideNo}>{i + 1}</Text>
                            </View>
                        ))}
                    </ScrollView>
                ) : media.kind === "frame" ? (
                    <View style={[styles.canvas, { width: w, height: h }]}>
                        <Image
                            source={{ uri: media.url }}
                            style={styles.fill}
                            resizeMode="contain"
                            accessibilityLabel={`A frame of ${chip.name}`}
                        />
                        {/* Said out loud, because a still of a film and the film
                            are indistinguishable until you press play and
                            nothing happens. */}
                        {chip.exports === 0 ? (
                            <Text style={styles.frameNote}>A frame, not the film</Text>
                        ) : null}
                    </View>
                ) : (
                    <View style={[styles.empty, { width: w, height: h }]}>
                        <Text style={styles.emptyTitle}>{chip.name}</Text>
                        <Text style={styles.emptyBody}>{media.reason}</Text>
                        {cutCanvasLabel(chip) ? (
                            <Text style={styles.emptyMeta}>{cutCanvasLabel(chip)}</Text>
                        ) : null}
                    </View>
                )}
            </View>

            {/* ── What the gate said about THIS cut ────────────────────────
                By name and never as a block: the renderer treats a shape in
                the band as a warning, and a decorative element there is no
                reason to refuse somebody's export (§7.9.4). Named when the cut
                is made and again in the export summary, so this is where the
                first of those two lands on the web. */}
            {chip.warnings.length > 0 ? (
                <View style={styles.warn}>
                    <FontAwesomeIcon icon={faTriangleExclamation} size={12} color={colors.orange} />
                    <View style={styles.warnBody}>
                        <Text style={styles.warnTitle}>
                            The safe-area check had {chip.warnings.length === 1 ? "a note" : "notes"} on
                            this cut
                        </Text>
                        {chip.warnings.map((line, i) => (
                            <Text key={`${i}-${line}`} style={styles.warnLine}>
                                {line}
                            </Text>
                        ))}
                        <Text style={styles.warnLine}>
                            The film is still made — this is a warning, not a block.
                        </Text>
                    </View>
                </View>
            ) : null}

            {note ? (
                <View style={styles.note}>
                    <FontAwesomeIcon icon={faCommentDots} size={12} color={colors.primary} />
                    <Text style={styles.noteText}>{note}</Text>
                </View>
            ) : null}
        </View>
    );
};

function useStyles(colors: ReturnType<typeof Colors>) {
    return useMemo(
        () =>
            StyleSheet.create({
                wrap: { flex: 1, backgroundColor: colors.black },
                canvasWrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 12 },
                canvas: {
                    backgroundColor: colors.black,
                    borderRadius: 10,
                    overflow: "hidden",
                    alignItems: "center",
                    justifyContent: "center",
                },
                fill: { width: "100%", height: "100%" },
                strip: { flexDirection: "row", gap: 10, alignItems: "center", paddingHorizontal: 4 },
                slide: {
                    width: 150,
                    height: 190,
                    borderRadius: 8,
                    overflow: "hidden",
                    backgroundColor: withAlpha(colors.white, 0.08),
                },
                slideNo: {
                    position: "absolute",
                    left: 6,
                    top: 6,
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    fontWeight: "700",
                    color: colors.white,
                    backgroundColor: withAlpha(colors.black, 0.55),
                    paddingHorizontal: 6,
                    borderRadius: 999,
                    overflow: "hidden",
                },
                frameNote: {
                    position: "absolute",
                    bottom: 8,
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    fontWeight: "600",
                    color: colors.white,
                    backgroundColor: withAlpha(colors.black, 0.55),
                    paddingHorizontal: 8,
                    paddingVertical: 2,
                    borderRadius: 999,
                    overflow: "hidden",
                },
                empty: {
                    backgroundColor: withAlpha(colors.white, 0.06),
                    borderRadius: 10,
                    alignItems: "center",
                    justifyContent: "center",
                    paddingHorizontal: 24,
                    gap: 6,
                },
                emptyTitle: {
                    fontSize: fs(14),
                    lineHeight: lh(19),
                    fontWeight: "700",
                    color: colors.white,
                    textAlign: "center",
                },
                emptyBody: {
                    fontSize: fs(12),
                    lineHeight: lh(17),
                    color: withAlpha(colors.white, 0.7),
                    textAlign: "center",
                },
                emptyMeta: {
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    color: withAlpha(colors.white, 0.5),
                },
                warn: {
                    flexDirection: "row",
                    gap: 8,
                    alignItems: "flex-start",
                    marginHorizontal: 12,
                    marginBottom: 8,
                    padding: 10,
                    borderRadius: 10,
                    backgroundColor: withAlpha(colors.orange, 0.14),
                },
                warnBody: { flex: 1, gap: 2 },
                warnTitle: {
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    fontWeight: "700",
                    color: colors.white,
                },
                warnLine: {
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    color: withAlpha(colors.white, 0.8),
                },
                note: {
                    flexDirection: "row",
                    gap: 8,
                    alignItems: "center",
                    marginHorizontal: 12,
                    marginBottom: 10,
                    padding: 10,
                    borderRadius: 10,
                    backgroundColor: withAlpha(colors.primary, 0.18),
                },
                noteText: {
                    flex: 1,
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    color: colors.white,
                },
            }),
        [colors]
    );
}

export default CutStage;
