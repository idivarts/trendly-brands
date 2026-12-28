/**
 * PlatformMediaTiles — one tile per destination, under the media stage.
 *
 * The stage shows ONE piece of media, which was the whole truth until a design
 * could hold one cut per platform. Now Instagram's film is 9:16 and YouTube's is
 * 16:9, each on its own variation, and the stage can only draw one of them: a
 * user looking at a vertical film has no way to know whether the landscape one
 * exists, let alone whether it is the one that will go out.
 *
 * So each destination gets a tile saying what IT is getting — its own film, or
 * the post's — in the post's own order. The row appears only when the
 * destinations are actually getting different things; see
 * platformMediaWorthShowing.
 *
 * Read-only by design. A platform's film comes from its cut, and a slide
 * removed here is one the next export puts straight back.
 */
import { fs, lh } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import { SOCIAL_PLATFORM_MAP } from "@/constants/Socials";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { faLayerGroup, faPlay } from "@fortawesome/free-solid-svg-icons";
import { useTheme } from "@react-navigation/native";
import React, { useMemo } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { tileOriginLine, type PlatformMediaTile } from "./platform-media";

export interface PlatformMediaTilesProps {
    tiles: PlatformMediaTile[];
    /** Open one of these files full-screen, where the host can. */
    onOpen?: (tile: PlatformMediaTile) => void;
}

const PlatformMediaTiles: React.FC<PlatformMediaTilesProps> = ({ tiles, onOpen }) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);

    if (tiles.length === 0) return null;

    return (
        <View style={styles.wrap}>
            <Text style={styles.label}>WHAT EACH PLATFORM GETS</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                {tiles.map((tile) => {
                    const meta = SOCIAL_PLATFORM_MAP[tile.platform];
                    const show = tile.show;
                    const url =
                        show.kind === "photo" || show.kind === "render" || show.kind === "player"
                            ? show.url
                            : undefined;
                    const first = tile.attachments.find((a) => !!(a.imageUrl || a.playUrl));
                    const thumb = show.kind === "slides" ? first?.imageUrl ?? undefined : url;
                    return (
                        <Pressable
                            key={tile.platform}
                            style={({ pressed }) => [styles.tile, pressed && !!onOpen && styles.pressed]}
                            onPress={onOpen ? () => onOpen(tile) : undefined}
                            disabled={!onOpen || show.kind === "nothing"}
                            accessibilityRole={onOpen ? "button" : "image"}
                            accessibilityLabel={`${tile.label}: ${tileOriginLine(tile)}`}
                        >
                            <View style={styles.frame}>
                                {thumb ? (
                                    <Image
                                        source={{ uri: thumb }}
                                        style={styles.fill}
                                        resizeMode="cover"
                                        accessibilityLabel=""
                                    />
                                ) : (
                                    <View style={styles.frameEmpty} />
                                )}
                                {/* A still of a film and a photograph look the
                                    same at 92px. The badge is what tells them
                                    apart, and a carousel says how many. */}
                                {show.kind === "render" || show.kind === "player" ? (
                                    <View style={styles.badge}>
                                        <FontAwesomeIcon icon={faPlay} size={8} color={colors.white} />
                                    </View>
                                ) : show.kind === "slides" ? (
                                    <View style={styles.badge}>
                                        <FontAwesomeIcon
                                            icon={faLayerGroup}
                                            size={8}
                                            color={colors.white}
                                        />
                                        <Text style={styles.badgeText}>{tile.attachments.length}</Text>
                                    </View>
                                ) : null}
                            </View>
                            <View style={styles.tileHead}>
                                {meta?.icon ? (
                                    <FontAwesomeIcon
                                        icon={meta.icon}
                                        size={10}
                                        color={colors.textSecondary}
                                    />
                                ) : null}
                                <Text style={styles.tileName} numberOfLines={1}>
                                    {tile.label}
                                </Text>
                            </View>
                            <Text
                                style={[styles.tileMeta, tile.origin === "own" && styles.tileMetaOwn]}
                                numberOfLines={1}
                            >
                                {tileOriginLine(tile)}
                            </Text>
                        </Pressable>
                    );
                })}
            </ScrollView>
        </View>
    );
};

function useStyles(colors: ReturnType<typeof Colors>) {
    return useMemo(
        () =>
            StyleSheet.create({
                wrap: { marginTop: 14, gap: 8 },
                label: {
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    fontWeight: "700",
                    letterSpacing: 0.6,
                    color: colors.textSecondary,
                },
                row: { flexDirection: "row", gap: 10, paddingBottom: 2 },
                tile: { width: 92, gap: 4 },
                pressed: { opacity: 0.7 },
                frame: {
                    width: 92,
                    height: 116,
                    borderRadius: 8,
                    overflow: "hidden",
                    backgroundColor: colors.tag,
                },
                frameEmpty: { flex: 1, backgroundColor: colors.tag },
                fill: { width: "100%", height: "100%" },
                badge: {
                    position: "absolute",
                    left: 6,
                    bottom: 6,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 3,
                    paddingHorizontal: 5,
                    paddingVertical: 2,
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.black, 0.55),
                },
                badgeText: {
                    fontSize: fs(9),
                    lineHeight: lh(13),
                    fontWeight: "700",
                    color: colors.white,
                },
                tileHead: { flexDirection: "row", alignItems: "center", gap: 4 },
                tileName: {
                    flexShrink: 1,
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    fontWeight: "700",
                    color: colors.text,
                },
                tileMeta: {
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    color: colors.textSecondary,
                },
                tileMetaOwn: { color: colors.primary, fontWeight: "600" },
            }),
        [colors]
    );
}

export default PlatformMediaTiles;
