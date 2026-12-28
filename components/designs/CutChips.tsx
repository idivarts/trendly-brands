/**
 * CutChips — the row above the canvas that says which film you are looking at.
 *
 *   Master  ·  Instagram Reels  ·  TikTok  ·  YouTube Shorts
 *
 * One chip per platform cut, the master first. Picking one loads that cut onto
 * the stage, and the chip carries the three things a person needs to review a
 * set of cuts without rendering them: a real frame of its own film where one
 * has been snapshotted, its state in the same four words the design statuses
 * use, and the safe-zone warnings the gate had about it — by name, never as a
 * block (§7.9.4, settled: a decorative shape in the band is no reason to refuse
 * somebody's export).
 *
 * All of the deciding is in design-cuts.ts; this file draws what it returns.
 */
import { fs, lh } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import { faScissors, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import React, { useMemo } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { cutCanvasLabel, type CutChip, type CutTone } from "./design-cuts";

export interface CutChipsProps {
    chips: CutChip[];
    /** "" is the master. */
    activeKey: string;
    onSelect: (key: string) => void;
    /** Shown at the end of the row when Export has cuts to offer. */
    onOfferCuts?: () => void;
    offerLabel?: string;
    busy?: boolean;
}

const CutChips: React.FC<CutChipsProps> = ({
    chips,
    activeKey,
    onSelect,
    onOfferCuts,
    offerLabel,
    busy = false,
}) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);

    const toneColor = (tone: CutTone): string => {
        switch (tone) {
            case "busy":
                return colors.primary;
            case "done":
                return colors.green;
            case "warn":
                return colors.orange;
            case "bad":
                return colors.red;
            default:
                return colors.textSecondary;
        }
    };

    return (
        <View style={styles.wrap}>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.row}
            >
                {chips.map((chip) => {
                    const on = chip.key === activeKey;
                    const canvas = cutCanvasLabel(chip);
                    return (
                        <Pressable
                            key={chip.key || "master"}
                            onPress={() => onSelect(chip.key)}
                            style={({ pressed }) => [
                                styles.chip,
                                on && styles.chipOn,
                                pressed && styles.pressed,
                            ]}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: on }}
                            /* The label carries the state and the warnings, because
                               a dot and an exclamation mark are not readable by
                               anything but an eye. */
                            accessibilityLabel={[
                                chip.name,
                                canvas,
                                chip.label,
                                chip.warnings.length > 0
                                    ? `${chip.warnings.length} safe-area ${chip.warnings.length === 1 ? "warning" : "warnings"}`
                                    : "",
                            ]
                                .filter(Boolean)
                                .join(", ")}
                        >
                            {/* A real frame of this cut's own film where one
                                exists — cheap, because a snapshot is one frame
                                and not a render. An aspect-ratio icon is the
                                fallback, not the plan. */}
                            {chip.thumbUrl ? (
                                <Image
                                    source={{ uri: chip.thumbUrl }}
                                    style={styles.thumb}
                                    resizeMode="cover"
                                    accessibilityLabel=""
                                />
                            ) : (
                                <View style={styles.thumbEmpty}>
                                    <FontAwesomeIcon
                                        icon={faScissors}
                                        size={9}
                                        color={on ? colors.onPrimary : colors.textSecondary}
                                    />
                                </View>
                            )}
                            <View style={styles.chipBody}>
                                <Text
                                    style={[styles.chipName, on && styles.chipNameOn]}
                                    numberOfLines={1}
                                >
                                    {chip.name}
                                </Text>
                                <View style={styles.chipMetaRow}>
                                    {chip.state === "rendering" ? (
                                        <ActivityIndicator size="small" color={toneColor("busy")} />
                                    ) : (
                                        <View
                                            style={[styles.dot, { backgroundColor: toneColor(chip.tone) }]}
                                        />
                                    )}
                                    <Text
                                        style={[styles.chipMeta, on && styles.chipMetaOn]}
                                        numberOfLines={1}
                                    >
                                        {canvas ? `${canvas} · ${chip.label}` : chip.label}
                                    </Text>
                                    {chip.warnings.length > 0 ? (
                                        <FontAwesomeIcon
                                            icon={faTriangleExclamation}
                                            size={9}
                                            color={colors.orange}
                                        />
                                    ) : null}
                                </View>
                            </View>
                        </Pressable>
                    );
                })}

                {onOfferCuts ? (
                    <Pressable
                        onPress={onOfferCuts}
                        disabled={busy}
                        style={({ pressed }) => [
                            styles.addChip,
                            (pressed || busy) && styles.pressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={offerLabel ?? "Create a cut for each platform"}
                    >
                        <FontAwesomeIcon icon={faScissors} size={10} color={colors.primary} />
                        <Text style={styles.addChipLabel}>{offerLabel ?? "Cut for each platform"}</Text>
                    </Pressable>
                ) : null}
            </ScrollView>
        </View>
    );
};

function useStyles(colors: ReturnType<typeof Colors>) {
    return useMemo(
        () =>
            StyleSheet.create({
                wrap: {
                    backgroundColor: colors.card,
                    // The row sits over the stage, so it casts downward like
                    // every other sticky header in the app.
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                    zIndex: 1,
                },
                row: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                },
                chip: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingLeft: 6,
                    paddingRight: 12,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor: colors.tag,
                    maxWidth: 260,
                },
                chipOn: {
                    backgroundColor: colors.primary,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 10,
                    shadowOpacity: 0.3,
                    elevation: 3,
                },
                pressed: { opacity: 0.7 },
                thumb: {
                    width: 26,
                    height: 26,
                    borderRadius: 999,
                    backgroundColor: colors.background,
                },
                thumbEmpty: {
                    width: 26,
                    height: 26,
                    borderRadius: 999,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: withAlpha(colors.textSecondary, 0.15),
                },
                chipBody: { flexShrink: 1 },
                chipName: {
                    fontSize: fs(12),
                    lineHeight: lh(16),
                    fontWeight: "700",
                    color: colors.text,
                },
                chipNameOn: { color: colors.onPrimary },
                chipMetaRow: { flexDirection: "row", alignItems: "center", gap: 5 },
                dot: { width: 6, height: 6, borderRadius: 999 },
                chipMeta: {
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    color: colors.textSecondary,
                    flexShrink: 1,
                },
                chipMetaOn: { color: withAlpha(colors.onPrimary, 0.85) },
                addChip: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.primary, 0.1),
                },
                addChipLabel: {
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    fontWeight: "700",
                    color: colors.primary,
                },
            }),
        [colors]
    );
}

export default CutChips;
