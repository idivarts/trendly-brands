/**
 * CutOfferModal — the question Export asks once.
 *
 * ── Why the question lives at Export ──────────────────────────────────────
 * A design starts as one film made for nowhere in particular, so the moment it
 * is about to EXIST as a file is the moment the platform it is for matters. Two
 * buttons, nothing clever (§7.5, settled — do not simplify this into one
 * action):
 *
 *   Export this film  — renders the single film unchanged. No cuts created.
 *   Create the cuts   — creates one cut per platform AND RENDERS NOTHING.
 *
 * The second one stopping is the point. The cuts arrive as documents to look
 * at, each checked as it is made with its warnings on its chip, and rendering
 * is the NEXT press of Export — by which time every cut is one somebody has
 * seen. Only a person's press makes cuts; the assistant never cuts on its own
 * initiative and never silently.
 */
import { fs, lh } from "@/constants/Typography";
import { useBreakpoints } from "@/hooks";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import { faScissors } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import React, { useMemo } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { cutOfferSentence, cutPlanLine, type DesignCutPlan } from "./design-cuts";

export interface CutOfferModalProps {
    visible: boolean;
    /** What accepting would create — the planned cuts the design does not have. */
    plans: DesignCutPlan[];
    /** Export the single film unchanged. No cuts created. */
    onExportFilm: () => void;
    /** Create one cut per platform, and render nothing. */
    onCreateCuts: () => void;
    onClose: () => void;
    creating?: boolean;
}

const CutOfferModal: React.FC<CutOfferModalProps> = ({
    visible,
    plans,
    onExportFilm,
    onCreateCuts,
    onClose,
    creating = false,
}) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    const styles = useStyles(colors, xl);

    const where = cutOfferSentence(plans);

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={styles.backdrop}>
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={creating ? undefined : onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                />
                <View style={styles.sheet} accessibilityViewIsModal>
                    <View style={styles.headIcon}>
                        <FontAwesomeIcon icon={faScissors} size={18} color={colors.primary} />
                    </View>
                    <Text style={styles.title}>One film, or one per platform?</Text>
                    <Text style={styles.subtitle}>
                        This film is one cut, made for no platform in particular. The post goes to{" "}
                        {where || "several platforms"} — and each of those has its own safe area and
                        its own best-performing resolution.
                    </Text>

                    <ScrollView style={styles.list} contentContainerStyle={styles.listBody}>
                        {plans.map((p) => (
                            <View key={p.key} style={styles.planRow}>
                                <View style={styles.planDot} />
                                <Text style={styles.planText}>{cutPlanLine(p)}</Text>
                            </View>
                        ))}
                    </ScrollView>

                    <Pressable
                        style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                        onPress={onCreateCuts}
                        disabled={creating}
                        accessibilityRole="button"
                        accessibilityLabel={`Create ${plans.length} cuts. This renders nothing.`}
                    >
                        {creating ? (
                            <ActivityIndicator size="small" color={colors.onPrimary} />
                        ) : (
                            <Text style={styles.primaryBtnText}>
                                Create {plans.length === 1 ? "the cut" : `the ${plans.length} cuts`}
                            </Text>
                        )}
                    </Pressable>
                    {/* The whole reason the two actions are kept apart, said
                        before the press rather than discovered after it. */}
                    <Text style={styles.hint}>
                        This renders nothing. You review each cut, fix what the reframe broke, and
                        Export renders all of them next time.
                    </Text>

                    <Pressable
                        style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                        onPress={onExportFilm}
                        disabled={creating}
                        accessibilityRole="button"
                        accessibilityLabel="Export this film unchanged, with no cuts"
                    >
                        <Text style={styles.secondaryBtnText}>Export this film</Text>
                    </Pressable>
                </View>
            </View>
        </Modal>
    );
};

function useStyles(colors: ReturnType<typeof Colors>, xl: boolean) {
    return useMemo(
        () =>
            StyleSheet.create({
                backdrop: {
                    flex: 1,
                    backgroundColor: colors.backdrop,
                    alignItems: "center",
                    justifyContent: xl ? "center" : "flex-end",
                    padding: xl ? 20 : 0,
                },
                sheet: {
                    width: "100%",
                    maxWidth: 440,
                    backgroundColor: colors.card,
                    borderRadius: xl ? 18 : 20,
                    padding: 22,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 12 },
                    shadowRadius: 32,
                    shadowOpacity: 0.18,
                    elevation: 14,
                },
                headIcon: {
                    width: 44,
                    height: 44,
                    borderRadius: 12,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: withAlpha(colors.primary, 0.12),
                    marginBottom: 14,
                },
                title: {
                    fontSize: fs(17),
                    lineHeight: lh(23),
                    fontWeight: "700",
                    color: colors.text,
                    marginBottom: 6,
                },
                subtitle: {
                    fontSize: fs(13),
                    lineHeight: lh(19),
                    color: colors.textSecondary,
                    marginBottom: 14,
                },
                list: { maxHeight: 190 },
                listBody: { gap: 8, paddingBottom: 4 },
                planRow: { flexDirection: "row", alignItems: "center", gap: 8 },
                planDot: {
                    width: 6,
                    height: 6,
                    borderRadius: 999,
                    backgroundColor: colors.primary,
                },
                planText: {
                    flex: 1,
                    fontSize: fs(12),
                    lineHeight: lh(17),
                    color: colors.text,
                },
                primaryBtn: {
                    marginTop: 16,
                    backgroundColor: colors.primary,
                    borderRadius: 12,
                    paddingVertical: 13,
                    alignItems: "center",
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 4 },
                    shadowRadius: 12,
                    shadowOpacity: 0.35,
                    elevation: 4,
                },
                primaryBtnText: {
                    fontSize: fs(14),
                    lineHeight: lh(19),
                    fontWeight: "700",
                    color: colors.onPrimary,
                },
                hint: {
                    marginTop: 8,
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    color: colors.textSecondary,
                    textAlign: "center",
                },
                secondaryBtn: {
                    marginTop: 10,
                    borderRadius: 12,
                    paddingVertical: 12,
                    alignItems: "center",
                    backgroundColor: colors.tag,
                },
                secondaryBtnText: {
                    fontSize: fs(13),
                    lineHeight: lh(18),
                    fontWeight: "600",
                    color: colors.text,
                },
                pressed: { opacity: 0.7 },
            }),
        [colors, xl]
    );
}

export default CutOfferModal;
