/**
 * A thin indeterminate bar that says "still arriving" without taking the
 * screen away.
 *
 * ── Why not a spinner in the middle of the page ───────────────────────────
 * The studio screen had no loading state at all: `design` was undefined
 * until the fetch resolved, so an empty player, an empty timeline and an
 * empty layer tree looked exactly like a design that had nothing in it.
 * People waited without knowing they were waiting.
 *
 * The obvious fix — a blocking overlay — would be worse than the silence.
 * The brief box is usable before the film arrives, and the read usually
 * takes well under a second, so covering a readable screen to announce it
 * would turn a quiet moment into a flash of nothing. A stripe under the
 * header is visible from anywhere on the page, costs no layout, and leaves
 * every control that already works still working.
 */
import Colors from "@/shared-uis/constants/Colors";
import { useTheme } from "@react-navigation/native";
import React, { useEffect, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

interface Props {
    /** Draw it, or draw nothing at all. */
    visible: boolean;
    /** Spoken by a screen reader, since the stripe itself says nothing. */
    label?: string;
}

const SWEEP_MS = 1100;
/** The travelling segment, as a fraction of the track. */
const SEGMENT = 0.4;

const LoadingStripe: React.FC<Props> = ({ visible, label = "Loading" }) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);
    const progress = useRef(new Animated.Value(0)).current;
    // Measured rather than assumed: the stripe spans whatever the header
    // spans, which differs between a phone and a resized desktop pane.
    const [track, setTrack] = React.useState(0);

    useEffect(() => {
        if (!visible) return;
        progress.setValue(0);
        const loop = Animated.loop(
            Animated.timing(progress, {
                toValue: 1,
                duration: SWEEP_MS,
                easing: Easing.inOut(Easing.ease),
                // Transform only, so the native driver is allowed here —
                // see the CLAUDE.md note about mixing drivers.
                useNativeDriver: true,
            })
        );
        loop.start();
        return () => loop.stop();
    }, [visible, progress]);

    if (!visible) return null;

    const travel = track * (1 + SEGMENT);
    return (
        <View
            style={styles.track}
            onLayout={(e) => setTrack(e.nativeEvent.layout.width)}
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            // Indeterminate: no value, because we do not know one and
            // inventing a percentage is a lie a screen reader will read out.
            accessibilityValue={{ text: label }}
            pointerEvents="none"
        >
            <Animated.View
                style={[
                    styles.segment,
                    {
                        width: track * SEGMENT,
                        transform: [
                            {
                                translateX: progress.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [-track * SEGMENT, travel],
                                }),
                            },
                        ],
                    },
                ]}
            />
        </View>
    );
};

function useStyles(colors: ReturnType<typeof Colors>) {
    return StyleSheet.create({
        track: {
            height: 2,
            width: "100%",
            overflow: "hidden",
            backgroundColor: colors.tag,
        },
        segment: {
            height: 2,
            backgroundColor: colors.primary,
        },
    });
}

export default LoadingStripe;
