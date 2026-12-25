import { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

// The panel this sits in uses the shared-uis palette, not the app's own —
// two different shapes with overlapping names. Matching it is what keeps the
// chip reading as one of the attachment chips beside it.
import Colors from "@/shared-uis/constants/Colors";
import { fs, lh } from "@/constants/Typography";
import { useTheme } from "@react-navigation/native";

import type { AiContextBlock, AiReachGroup } from "@/utils/ai-context/parse";

export interface AiContextChipProps {
    blocks: AiContextBlock[];
    /**
     * Short label for the chip itself, e.g. "Content attached". The chip says
     * WHAT is attached; the sheet says what is in it.
     */
    label: string;
    /**
     * What the assistant can go and FETCH, as opposed to what it holds.
     *
     * Both halves matter since the standing context shrank from ~2,900
     * tokens to ~270: the handed half is small on purpose now, and a chip
     * describing only that half describes something smaller than the truth
     * — which is how a user ends up pasting their own palette into a prompt
     * beside an agent that could have fetched it.
     *
     * Empty against an older backend, and then the chip renders exactly as
     * it did before this existed.
     */
    reach?: AiReachGroup[];
}

/**
 * Tells the user the assistant already knows about their work, and shows what.
 *
 * ── Why a chip and not a line of prose ──────────────────────────────────
 * The context is in every turn, so a sentence in the greeting would be read
 * once and forgotten by the third message — and the question it answers
 * ("does it know what this post is about?") is asked when the user is about
 * to type, not when the panel opened. A chip above the composer is where
 * they are looking at that moment, and it reads the way an attachment does,
 * which is what this is: a thing silently riding along with what they send.
 *
 * ── Why it opens the actual text ────────────────────────────────────────
 * A chip that says "content attached" and cannot be opened asks for trust
 * without offering any. The sheet shows the bytes the model was given, so
 * a user who suspects the assistant has the wrong brief can check instead
 * of guessing — and when it IS wrong, they can see exactly which field to
 * fix on the content screen.
 */
export function AiContextChip({ blocks, label, reach = [] }: AiContextChipProps) {
    const theme = useTheme();
    const colors = useMemo(() => Colors(theme), [theme]);
    const styles = useMemo(() => makeStyles(colors), [colors]);
    const [open, setOpen] = useState(false);

    // Nothing to tell: a design that stands on its own with nothing written
    // in it yet. A chip promising context there would be a lie.
    if (blocks.length === 0) return null;

    // A number, not a second sentence: the chip is one line above the
    // composer, and the sheet is where the groups are named.
    const canFetch = reach.reduce((n, g) => n + g.count, 0);

    return (
        <>
            <View style={styles.row}>
                <Pressable
                    onPress={() => setOpen(true)}
                    style={styles.chip}
                    accessibilityRole="button"
                    accessibilityLabel={`${label}. Open to see what the assistant knows.`}
                >
                    <View style={styles.accent} />
                    <Text style={styles.chipText} numberOfLines={1}>
                        {label}
                    </Text>
                    {canFetch > 0 && <Text style={styles.chipCount}>+{canFetch}</Text>}
                    <Text style={styles.chipHint}>View</Text>
                </Pressable>
            </View>

            <Modal
                visible={open}
                transparent
                animationType="fade"
                onRequestClose={() => setOpen(false)}
            >
                <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
                    {/*
                        Stops a tap inside the sheet closing it. The backdrop is
                        the Pressable, so without this every tap on the text —
                        including a drag to select it, which is the main reason
                        anyone opens this — would dismiss the sheet.
                    */}
                    <Pressable style={styles.sheet} onPress={() => {}}>
                        <View style={styles.sheetHead}>
                            <Text style={styles.sheetTitle}>What the assistant knows</Text>
                            <Pressable
                                onPress={() => setOpen(false)}
                                accessibilityRole="button"
                                accessibilityLabel="Close"
                                style={styles.close}
                            >
                                <Text style={styles.closeText}>✕</Text>
                            </Pressable>
                        </View>
                        <Text style={styles.sheetHint}>
                            {canFetch > 0
                                ? "The text below goes with every message, so you never have to repeat it. The rest it fetches when a question needs it."
                                : "Sent with every message in this conversation, so you never have to repeat it."}
                        </Text>
                        <ScrollView style={styles.sheetBody}>
                            {blocks.map((b) => (
                                <View key={b.key} style={styles.block}>
                                    <Text style={styles.blockTitle}>{b.title}</Text>
                                    {/* Monospace, because much of this is a timeline
                                        read in columns and a proportional font makes
                                        the rows stop lining up. */}
                                    <Text style={styles.blockBody} selectable>
                                        {b.body}
                                    </Text>
                                </View>
                            ))}

                            {/*
                                The second half: what it can go and GET.

                                Under the sent text, not above it. The question
                                that brings someone here is "does it have the
                                right brief", and that is answered by the bytes.
                                The reach answers the question they ask next —
                                why their brand colours are not in the brief:
                                because the assistant fetches them.
                            */}
                            {reach.length > 0 && (
                                <View style={styles.reach}>
                                    <Text style={styles.blockTitle}>
                                        And it can fetch, whenever a question needs it
                                    </Text>
                                    {reach.map((g) => (
                                        <View key={g.key} style={styles.reachRow}>
                                            <View style={styles.reachHead}>
                                                <Text style={styles.reachTitle}>{g.title}</Text>
                                                <Text style={styles.reachCount}>{g.count}</Text>
                                            </View>
                                            {g.note !== "" && (
                                                <Text style={styles.reachNote}>{g.note}</Text>
                                            )}
                                        </View>
                                    ))}
                                </View>
                            )}
                        </ScrollView>
                    </Pressable>
                </Pressable>
            </Modal>
        </>
    );
}

const makeStyles = (colors: ReturnType<typeof Colors>) =>
    StyleSheet.create({
        row: { flexDirection: "row", paddingHorizontal: 12, paddingBottom: 6 },
        chip: {
            flexDirection: "row",
            alignItems: "center",
            overflow: "hidden",
            borderRadius: 8,
            backgroundColor: colors.tag,
            // Hugs its text rather than filling the row: it sits where the
            // attachment chips sit and has to read as one of them.
            alignSelf: "flex-start",
            maxWidth: "100%",
        },
        accent: { width: 3, alignSelf: "stretch", backgroundColor: colors.primary },
        chipText: {
            color: colors.text,
            fontSize: fs(12),
            lineHeight: lh(16),
            paddingVertical: 5,
            paddingLeft: 8,
            flexShrink: 1,
        },
        chipHint: {
            color: colors.primary,
            fontSize: fs(11),
            lineHeight: lh(16),
            paddingVertical: 5,
            paddingHorizontal: 8,
            fontWeight: "600",
        },
        backdrop: {
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.5)",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
        },
        sheet: {
            width: "100%",
            maxWidth: 680,
            maxHeight: "85%",
            borderRadius: 14,
            backgroundColor: colors.card,
            paddingTop: 14,
            paddingBottom: 10,
        },
        sheetHead: {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 16,
        },
        sheetTitle: { color: colors.text, fontSize: fs(16), lineHeight: lh(22), fontWeight: "700" },
        close: { padding: 6 },
        closeText: { color: colors.text, fontSize: fs(14), lineHeight: lh(18) },
        sheetHint: {
            color: colors.textSecondary,
            fontSize: fs(12),
            lineHeight: lh(17),
            paddingHorizontal: 16,
            paddingTop: 2,
            paddingBottom: 8,
        },
        sheetBody: { paddingHorizontal: 16 },
        block: { paddingBottom: 14 },
        blockTitle: {
            color: colors.text,
            fontSize: fs(12),
            lineHeight: lh(16),
            fontWeight: "700",
            textTransform: "uppercase",
            letterSpacing: 0.4,
            paddingBottom: 4,
        },
        blockBody: {
            color: colors.textSecondary,
            fontSize: fs(12),
            lineHeight: lh(18),
            fontFamily: "monospace",
        },

        // The chip's "+43". A badge, so the row still ends in View — the
        // affordance that opens the sheet where both halves are explained.
        chipCount: {
            color: colors.textSecondary,
            fontSize: fs(10),
            lineHeight: lh(16),
            fontWeight: "700",
            paddingVertical: 5,
            paddingLeft: 6,
        },

        // Ruled off, not just spaced: above are the literal bytes the model
        // received, below is a description of capability. A reader who
        // scrolls in without noticing the change takes the group names for
        // more prompt text.
        reach: {
            marginTop: 4,
            paddingTop: 14,
            paddingBottom: 6,
            borderTopWidth: 1,
            borderTopColor: colors.border,
        },
        reachRow: { paddingBottom: 10 },
        reachHead: { flexDirection: "row", alignItems: "center", gap: 7 },
        reachTitle: {
            color: colors.text,
            fontSize: fs(13),
            lineHeight: lh(18),
            fontWeight: "600",
            flexShrink: 1,
        },
        reachCount: {
            color: colors.textSecondary,
            fontSize: fs(10),
            lineHeight: lh(14),
            fontWeight: "700",
        },
        // Proportional, unlike the blocks above: these are sentences, and
        // the monospace up there is for timelines read in columns.
        reachNote: {
            color: colors.textSecondary,
            fontSize: fs(12),
            lineHeight: lh(17),
            paddingTop: 2,
        },
    });
