/**
 * MediaLaneCards — the Media Stage's empty state.
 *
 * Three peer cards (two for video, which has no photoreal generation) that each
 * start one creation lane. Deliberately equal weight: picking a lane is a real
 * choice, not a primary action with a consolation link underneath. Once a lane
 * is picked the others disappear until the media is cleared.
 */
import { ContentType } from "@/components/content-calendar/types";
import { fs, lh } from "@/constants/Typography";
import { useBreakpoints } from "@/hooks";
import Colors from "@/shared-uis/constants/Colors";
import {
    faArrowUpFromBracket,
    faWandMagicSparkles,
} from "@fortawesome/free-solid-svg-icons";
import { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { MediaLane, lanesFor } from "./media-lane";
import { MEDIA_SPEC } from "./media-spec";

interface Props {
    contentType: ContentType;
    onPick: (lane: MediaLane) => void;
    /**
     * The lane whose press is still being acted on, if any.
     *
     * ⚠️ "Design with AI" does not open a panel — it looks a film up, creates
     * one when there is none, and navigates. Two requests, a second or more,
     * and until this prop existed the card looked exactly as it had before
     * the press for the whole of it. A press with no visible effect gets
     * pressed again, and the guard against that is a ref, which by design
     * causes no re-render: nothing on this screen could show the wait.
     */
    busyLane?: MediaLane | null;
}

interface CardCopy {
    icon: IconDefinition;
    title: string;
    sub: string;
}

function copyFor(lane: MediaLane, contentType: ContentType): CardCopy {
    const spec = MEDIA_SPEC[contentType];
    const noun = spec.multi ? "slides" : spec.kind === "video" ? "video" : "image";

    switch (lane) {
        case "design":
            // Naming the approaches here is what tells the user the AI card is
            // not just "the graphic one" — photoreal and stock live behind it
            // too, and a card that says only "tell the AI what you want" reads
            // as the narrow option beside a concrete "upload your own".
            return {
                icon: faWandMagicSparkles,
                title: "Design with AI",
                sub:
                    spec.kind === "video"
                        ? "Motion graphics, a generative clip, or a cut of your own footage."
                        : "A graphic layout, a photoreal image, or stock photography.",
            };
        case "upload":
            return {
                icon: faArrowUpFromBracket,
                title: spec.multi ? "Upload your slides" : `Upload your own ${noun}`,
                sub: `Use ${spec.multi ? "slides" : `a ${noun}`} you've already made.`,
            };
    }
}

const MediaLaneCards: React.FC<Props> = ({ contentType, onPick, busyLane }) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    const lanes = lanesFor(contentType);
    const styles = useStyles(colors, xl);

    return (
        <View style={styles.row}>
            {lanes.map((lane) => {
                const { icon, title, sub } = copyFor(lane, contentType);
                const busy = busyLane === lane;
                // Only the lane being acted on is disabled. The other card
                // is a different destination and there is no reason the user
                // cannot change their mind mid-wait.
                return (
                    <Pressable
                        key={lane}
                        style={({ pressed }) => [
                            styles.card,
                            pressed && styles.pressed,
                            busy && styles.cardBusy,
                        ]}
                        onPress={() => onPick(lane)}
                        disabled={busy}
                        accessibilityRole="button"
                        accessibilityState={{ disabled: busy, busy }}
                        accessibilityLabel={busy ? `Opening ${title}` : title}
                    >
                        <View style={styles.iconBadge}>
                            {busy ? (
                                <ActivityIndicator size="small" color={colors.primary} />
                            ) : (
                                <FontAwesomeIcon icon={icon} size={16} color={colors.primary} />
                            )}
                        </View>
                        {/* The title stays put and the SUBTITLE carries the
                            state. Swapping the title would move the card's
                            one landmark at the moment the user is watching
                            it, which reads as the card being replaced. */}
                        <Text style={styles.title}>{title}</Text>
                        <Text style={styles.sub}>{busy ? "Opening Design Studio…" : sub}</Text>
                    </Pressable>
                );
            })}
        </View>
    );
};

function useStyles(colors: ReturnType<typeof Colors>, xl: boolean) {
    return StyleSheet.create({
        row: {
            flexDirection: xl ? "row" : "column",
            gap: 12,
        },
        // Dimmed rather than greyed out: the card is still the thing being
        // acted on, and a disabled-looking card reads as "not available".
        cardBusy: {
            opacity: 0.65,
        },
        card: {
            flex: xl ? 1 : undefined,
            gap: 8,
            padding: 16,
            borderRadius: 14,
            // A distinct surface on top of the Media Stage's own card, lifted with
            // a shadow rather than outlined.
            backgroundColor: colors.tag,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 8,
            shadowOpacity: 0.07,
            elevation: 3,
        },
        pressed: {
            opacity: 0.85,
            shadowColor: colors.primary,
            shadowOffset: { width: 0, height: 4 },
            shadowRadius: 12,
            shadowOpacity: 0.35,
            elevation: 5,
        },
        iconBadge: {
            width: 38,
            height: 38,
            borderRadius: 11,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.card,
        },
        title: {
            fontSize: fs(14),
            fontWeight: "800",
            color: colors.text,
        },
        sub: {
            fontSize: fs(12),
            lineHeight: lh(17),
            color: colors.textSecondary,
        },
    });
}

export default MediaLaneCards;
