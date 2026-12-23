import { fs, lh } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { useTheme } from "@react-navigation/native";
import { useMemo, useState, type ReactElement } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { checkedOutLine, type DesignStatusFields } from "./design-status";

/**
 * Said at the top of a design that is being edited on someone's computer.
 *
 * A banner rather than a lock over the screen: everything here is still
 * worth reading — the script, the stills, the thread — and the newest film
 * is simply somewhere else. Covering it would hide the thing the user came
 * to look at in order to tell them about it.
 */
export function DesignCheckedOutBanner({
    design,
    onTakeBack,
}: {
    design: DesignStatusFields | null | undefined;
    onTakeBack?: () => Promise<void>;
}): ReactElement | null {
    const theme = useTheme();
    const styles = useStyles(Colors(theme));
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);

    const line = checkedOutLine(design);
    if (!line) return null;

    return (
        <View style={styles.root}>
            <Text style={styles.line}>
                {line} Edits here are paused until it is checked in.
            </Text>
            {onTakeBack ? (
                asking ? (
                    <View style={styles.askRow}>
                        {/*
                            The warning IS the feature. Taking it back
                            discards whatever has not been pushed, which on
                            a laptop may be an afternoon — and the person
                            who loses it is not the one pressing this.
                        */}
                        <Text style={styles.warn}>
                            Anything not yet sent back from that computer will be lost.
                        </Text>
                        <Pressable
                            onPress={() => {
                                setBusy(true);
                                void onTakeBack().finally(() => {
                                    setBusy(false);
                                    setAsking(false);
                                });
                            }}
                            disabled={busy}
                            style={({ pressed }) => [styles.danger, pressed && styles.dim]}
                            accessibilityRole="button"
                        >
                            <Text style={styles.dangerLabel}>
                                {busy ? "Taking it back…" : "Take it back anyway"}
                            </Text>
                        </Pressable>
                        <Pressable
                            onPress={() => setAsking(false)}
                            disabled={busy}
                            style={({ pressed }) => [styles.ghost, pressed && styles.dim]}
                            accessibilityRole="button"
                        >
                            <Text style={styles.ghostLabel}>Leave it</Text>
                        </Pressable>
                    </View>
                ) : (
                    <Pressable
                        onPress={() => setAsking(true)}
                        style={({ pressed }) => [styles.ghost, pressed && styles.dim]}
                        accessibilityRole="button"
                    >
                        <Text style={styles.ghostLabel}>Take control back</Text>
                    </Pressable>
                )
            ) : null}
        </View>
    );
}

function useStyles(colors: ReturnType<typeof Colors>) {
  return useMemo(
    () =>
      StyleSheet.create({
    root: {
        flexDirection: Platform.OS === "web" ? "row" : "column",
        alignItems: Platform.OS === "web" ? "center" : "flex-start",
        gap: 10,
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 10,
        backgroundColor: colors.platinum,
        borderWidth: 1,
        borderColor: colors.lightgray,
    },
    line: { flex: 1, fontSize: fs(13), lineHeight: lh(18), color: colors.text },
    askRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
    warn: { fontSize: fs(12), lineHeight: lh(16), color: colors.red },
    ghost: {
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.lightgray,
    },
    ghostLabel: { fontSize: fs(12), lineHeight: lh(16), color: colors.text },
    danger: {
        paddingVertical: 6,
        paddingHorizontal: 12,
        borderRadius: 8,
        backgroundColor: colors.red,
    },
    dangerLabel: { fontSize: fs(12), lineHeight: lh(16), color: colors.white },
        dim: { opacity: 0.6 },
      }),
    [colors]
  );
}
