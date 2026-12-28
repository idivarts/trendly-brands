import { fs, lh } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { useTheme } from "@react-navigation/native";
import { useState } from "react";
import { Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import { ActivityIndicator, Text } from "react-native-paper";

/**
 * What happens to the design on a post that is being deleted.
 *
 * Mirrors the backend's `linkedDesign` query parameter exactly — see
 * trendlymodels.LinkDelete. "keep" is the safe one and the one an absent
 * answer means there, so it is the one this offers first.
 */
export type LinkedDesignChoice = "keep" | "delete";

/**
 * The delete that has to ask a second question.
 *
 * ── Why this is not the shared ConfirmationModal ────────────────────────────
 * That one is title + description + confirm + cancel, and this needs three
 * answers: take the design too, leave it, or do neither. Folding a third
 * answer into "cancel" would make the safe choice and the abort the same
 * button, which is exactly the press somebody makes when they are not sure.
 *
 * Extending the shared component was the alternative and it lives in the
 * `shared-uis` submodule, where a change needs its own PR merged to its own
 * dev before this repo can point at it — a lot of ceremony for a dialog one
 * screen raises.
 */
export function DeletePostModal({
    visible,
    title,
    hasLinkedDesign,
    scheduledNote = false,
    onCancel,
    onConfirm,
}: {
    visible: boolean;
    /** The post's own title, for the sentence. */
    title: string;
    /** False when there is no design to ask about — then this is a plain confirm. */
    hasLinkedDesign: boolean;
    /**
     * The post is scheduled, so the delete cancels that first. Said here
     * rather than in a confirm of its own: the schedule is something to
     * cancel on the way, not a separate decision.
     */
    scheduledNote?: boolean;
    onCancel: () => void;
    onConfirm: (choice: LinkedDesignChoice) => Promise<void> | void;
}) {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);
    const [busy, setBusy] = useState<LinkedDesignChoice | null>(null);

    const named = title.trim() || "This post";

    const run = async (choice: LinkedDesignChoice) => {
        if (busy) return;
        setBusy(choice);
        try {
            await onConfirm(choice);
        } finally {
            setBusy(null);
        }
    };

    return (
        <Modal animationType="fade" transparent visible={visible} onRequestClose={onCancel}>
            <View style={styles.backdrop}>
                <View style={styles.sheet}>
                    <Text style={styles.title}>
                        {hasLinkedDesign ? "Delete this post and its design?" : "Delete this post?"}
                    </Text>
                    <Text style={styles.body}>
                        {hasLinkedDesign
                            ? `"${named}" has a design attached. Deleting the post does not have to delete the design — a design can stand on its own, and the same one may be used again.`
                            : `"${named}" will be permanently deleted. This cannot be undone.`}
                    </Text>
                    {scheduledNote ? (
                        <Text style={styles.scheduled}>
                            This post is scheduled. Its schedule is cancelled first.
                        </Text>
                    ) : null}

                    {hasLinkedDesign ? (
                        <View style={styles.choices}>
                            <Choice
                                styles={styles}
                                colors={colors}
                                label="Delete the post only"
                                note="The design stays in Design Studio, no longer attached to anything."
                                busy={busy === "keep"}
                                disabled={busy !== null}
                                onPress={() => void run("keep")}
                            />
                            <Choice
                                styles={styles}
                                colors={colors}
                                label="Delete both"
                                note="The post and its design go. This cannot be undone."
                                danger
                                busy={busy === "delete"}
                                disabled={busy !== null}
                                onPress={() => void run("delete")}
                            />
                        </View>
                    ) : (
                        <View style={styles.choices}>
                            <Choice
                                styles={styles}
                                colors={colors}
                                label="Delete the post"
                                note="This cannot be undone."
                                danger
                                busy={busy === "keep"}
                                disabled={busy !== null}
                                onPress={() => void run("keep")}
                            />
                        </View>
                    )}

                    <Pressable
                        onPress={onCancel}
                        disabled={busy !== null}
                        accessibilityRole="button"
                        style={styles.cancel}
                    >
                        <Text style={styles.cancelText}>Cancel</Text>
                    </Pressable>
                </View>
            </View>
        </Modal>
    );
}

function Choice({
    styles,
    colors,
    label,
    note,
    danger = false,
    busy,
    disabled,
    onPress,
}: {
    styles: ReturnType<typeof useStyles>;
    colors: ReturnType<typeof Colors>;
    label: string;
    note: string;
    danger?: boolean;
    busy: boolean;
    disabled: boolean;
    onPress: () => void;
}) {
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={`${label}. ${note}`}
            style={[styles.choice, danger && styles.choiceDanger, disabled && styles.choiceDim]}
        >
            <View style={styles.choiceText}>
                <Text style={[styles.choiceLabel, danger && styles.choiceLabelDanger]}>{label}</Text>
                <Text style={styles.choiceNote}>{note}</Text>
            </View>
            {busy ? <ActivityIndicator size="small" color={danger ? colors.red : colors.primary} /> : null}
        </Pressable>
    );
}

const useStyles = (colors: ReturnType<typeof Colors>) =>
    StyleSheet.create({
        backdrop: {
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
            backgroundColor: colors.backdrop,
            padding: 20,
        },
        sheet: {
            width: "100%",
            backgroundColor: colors.background,
            borderRadius: 16,
            padding: 24,
            gap: 16,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 6 },
            shadowRadius: 20,
            shadowOpacity: 0.18,
            elevation: 8,
            ...(Platform.OS === "web" && { maxWidth: 460 }),
        },
        title: {
            fontSize: fs(18),
            lineHeight: lh(24),
            fontWeight: "bold",
        },
        body: {
            fontSize: fs(14),
            lineHeight: lh(21),
            color: colors.text,
        },
        scheduled: {
            fontSize: fs(12),
            lineHeight: lh(17),
            color: colors.textSecondary,
        },
        choices: {
            gap: 10,
        },
        choice: {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            padding: 14,
            borderRadius: 12,
            backgroundColor: colors.tag,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 1 },
            shadowRadius: 3,
            shadowOpacity: 0.04,
            elevation: 1,
        },
        choiceDanger: {
            backgroundColor: colors.red,
        },
        choiceDim: {
            opacity: 0.6,
        },
        choiceText: {
            flex: 1,
            gap: 3,
        },
        choiceLabel: {
            fontSize: fs(15),
            lineHeight: lh(20),
            fontWeight: "bold",
        },
        choiceLabelDanger: {
            color: colors.white,
        },
        choiceNote: {
            fontSize: fs(12),
            lineHeight: lh(17),
            color: colors.textSecondary,
        },
        cancel: {
            alignSelf: "flex-end",
            paddingVertical: 8,
            paddingHorizontal: 4,
        },
        cancelText: {
            fontSize: fs(14),
            lineHeight: lh(20),
            color: colors.primary,
            fontWeight: "bold",
        },
    });
