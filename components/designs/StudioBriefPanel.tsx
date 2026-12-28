/**
 * The left column: the conversation about the film, and the few actions
 * that are not part of it.
 *
 * ── It is mostly a frame now ─────────────────────────────────────────────
 * This started as the brief plus two buttons, and every piece of it has
 * since moved to where it belonged. Render went to the page header. The
 * status line went into the thread's own header, as its subtitle. The
 * scoped "change this element" box went away entirely, because the thread
 * carries the selection as a focus chip and was asking the same question
 * one box lower.
 *
 * What is left: the thread fills the column, and beneath it an action bar
 * that is drawn ONLY when it has something in it — a plan gate, the export
 * links once a render exists, a note about the linked post, a low-token
 * warning. The `brief` branch below is the no-thread fallback, which is
 * reached before the route resolves a designId.
 */
import { UpgradeInline } from "@/components/billing/EntitlementGate";
import { fs, lh } from "@/constants/Typography";
import Toaster from "@/shared-uis/components/toaster/Toaster";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import { useTheme } from "@react-navigation/native";
import React, { useMemo } from "react";
import * as Clipboard from "expo-clipboard";
import { Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import type { DesignGate, DesignStatus } from "./design-status";

export interface StudioBriefPanelProps {
    brief: string;
    /** The finished film, once there is one. */
    renderUrl?: string;
    /** The player page, once the film has been written. */
    previewUrl?: string;
    onBriefChange: (text: string) => void;
    status: DesignStatus;
    gate: DesignGate;
    /**
     * Whether exporting this design costs the wallet anything.
     *
     * ⚠️ The money wall above is about WRITING, which is never free. A still —
     * and a carousel of stills — is a screenshot: the backend charges it
     * nothing and answers 200 even on an empty wallet. Without this the panel
     * says "you're out of AI tokens" over a design whose export the server
     * would do happily, and the user reads one wall as both.
     */
    exportIsFree?: boolean;
    /** What actually stands between the user and an export. Usually nothing. */
    exportGate?: DesignGate;
    tokenState: string;

    written: boolean;
    authoring: boolean;
    rendering: boolean;
    /** True while the film is being finished: media resolved, gate run. */
    preparing: boolean;
    submitting: boolean;
    linkedToContent: boolean;

    onAuthor: () => void;
    onRender: () => void;

    /**
     * The conversation. This panel IS the conversation when it has one.
     *
     * ── Why there is no brief box beside it ──────────────────────────────
     * They are the same question asked twice. A brief box says "what should
     * this film be" and a thread says "what would you like"; a panel
     * holding both invites someone to rewrite the brief, press nothing, and
     * wonder why the film did not change.
     *
     * An empty film is no exception, and that is the part worth stating:
     * the first message IS the brief. The backend's start_design_authoring
     * tool takes it and queues the same authoring job the old button did,
     * so nothing is lost by the box going — the work still runs as a job
     * that survives a closed tab, and the user describes their film by
     * saying what they want rather than by filling in a field and hunting
     * for the button under it.
     *
     * The brief box below is the FALLBACK, for a studio mounted without a
     * thread at all. Without it this panel would be an empty box.
     */
    chat?: React.ReactNode;
}

const StudioBriefPanel: React.FC<StudioBriefPanelProps> = ({
    chat,
    brief,
    renderUrl,
    previewUrl,
    onBriefChange,
    status,
    gate,
    exportIsFree = false,
    exportGate = null,
    tokenState,
    written,
    authoring,
    rendering,
    preparing,
    submitting,
    linkedToContent,
    onAuthor,
    onRender,
}) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(colors);

    // Whether the thread is the panel. Read in three places — which of the
    // two fills it, whether Render is the primary action, and whether the
    // authoring button is offered at all — so it is decided once rather
    // than re-derived and allowed to disagree.
    //
    // NOT gated on the film existing: an empty film is exactly where the
    // conversation should start, because the first message is the brief.
    const showChat = !!chat;

    // ── Why there is no "change this element" box here ──────────────────
    // There used to be one, above the thread: a heading naming the
    // selection, a text box and a Change button, posting to the narrower
    // element/ai endpoint. It was two inputs stacked on one another asking
    // the same question, and the lower one had already won — the thread
    // carries the selection as a focus chip, so "make this bigger" typed
    // there means that element and nothing else.
    //
    // The scoped endpoint is cheaper and cannot wander, which is why the
    // box survived Phase 20. It is not worth a second composer: a person
    // reading "Change “Morning”" above a chat that is already focused on
    // Morning has to work out which of the two to use, and either answer
    // is a change to the same element.

    // ── Anything to put in the action bar? ──────────────────────────────
    // Asked before drawing it, because the bar used to render regardless:
    // in chat mode on a written film every child is conditional and all of
    // them were false, leaving 28px of padding and an empty flex row under
    // the composer — a band of nothing between the thread and the edge of
    // the screen that looked like a component failing to load.
    const gated = gate === "tokens_exhausted" || gate === "plan_locked";
    // ── Why an unwritten film always has an action bar ──────────────────
    // To hold one sentence about what writing costs, said BEFORE the brief
    // rather than after the bill. Authoring is no longer one model call: the
    // job drafts the film, runs the renderer's own gate on it, reads the
    // findings and writes it again — several frontier-model calls carrying a
    // whole film in context, where a chat message carries a sentence.
    //
    // The backend gates an empty wallet and a locked plan (the two branches
    // below), but a gate is a wall and this is a price. Someone who types a
    // brief, watches the balance drop by a multiple of what they expected and
    // was never told has been surprised by us, not by their plan.
    const hasActions =
        gated ||
        !showChat ||
        !written ||
        !!renderUrl ||
        linkedToContent ||
        tokenState === "critical" ||
        tokenState === "low";

    /**
     * The finished film's own links.
     *
     * ⚠️ Drawn in the money-walled branches too. Copying a URL and opening a
     * file that already exists is not metered — the tokens for it were spent
     * when it was rendered — so hiding it behind "you're out of AI tokens"
     * takes away something nothing is charging for, from the user least able
     * to replace it.
     */
    const exportRow = !renderUrl ? null : (
        <View style={styles.row}>
            <Pressable
                onPress={() => {
                    Clipboard.setStringAsync(renderUrl);
                    Toaster.success("Link copied", "The film's URL is on your clipboard.");
                }}
                style={({ pressed }) => [styles.exportBtn, pressed && styles.dim]}
                accessibilityRole="button"
            >
                <Text style={styles.exportLabel}>Copy link</Text>
            </Pressable>
            <Pressable
                onPress={() => Linking.openURL(renderUrl)}
                style={({ pressed }) => [styles.exportBtn, pressed && styles.dim]}
                accessibilityRole="button"
            >
                <Text style={styles.exportLabel}>Open file</Text>
            </Pressable>
        </View>
    );

    /**
     * Said beside the wallet wall, never instead of it.
     *
     * The wall is true about writing and false about this export, and a user
     * who reads one as both does not press a button the server would answer.
     * Only when nothing else is in the export's way.
     */
    const freeExportNote =
        exportIsFree && written && !exportGate ? (
            <Text style={styles.note}>
                Exporting this one is free — a photo is a screenshot, not a render, so it spends
                nothing from the wallet. You can still export it.
            </Text>
        ) : null;

    return (
        <View style={styles.root}>
            {/* ── The status, where the thread's header shows it ──────────
                In chat mode this is the AIChatPanel's own subtitle, under
                "Design Studio" — see the subtitle prop passed at the mount.
                A strip of its own above the panel spent a whole band of a
                narrow column on one sentence and pushed the conversation
                down. Without a thread there is no header to carry it, so
                the strip stays for that case. */}
            {!showChat && (
                <View style={styles.statusStrip}>
                    <View style={styles.statusRow}>
                        <View
                            style={[
                                styles.dot,
                                status.bad && styles.dotBad,
                                status.busy && styles.dotBusy,
                            ]}
                        />
                        <Text style={[styles.statusText, status.bad && styles.statusBad]}>
                            {status.detail || "Ready when you are."}
                        </Text>
                    </View>
                </View>
            )}

            {showChat ? (
                // The thread fills everything between the status line and
                // the actions. It brings its own scrolling, composer and
                // history, so it must not be nested in the ScrollView below.
                <View style={styles.chat}>{chat}</View>
            ) : (
            <ScrollView contentContainerStyle={styles.body}>
                <Text style={styles.label}>What should this film be?</Text>
                <TextInput
                    value={brief}
                    onChangeText={onBriefChange}
                    placeholder="A 10-second vertical reel for our cold brew: a hook, three benefits, a sign-off."
                    placeholderTextColor={colors.textSecondary}
                    multiline
                    style={styles.input}
                    editable={!authoring}
                />
            </ScrollView>
            )}

            {hasActions && (
            <View style={styles.actions}>
                {gate === "tokens_exhausted" ? (
                    <>
                        <UpgradeInline
                            message="You're out of AI tokens this month. Add a top-up to keep writing designs."
                            ctaLabel="Add tokens"
                            feature="design_studio"
                            reason="tokens_exhausted"
                        />
                        {freeExportNote}
                        {exportRow}
                    </>
                ) : gate === "plan_locked" ? (
                    <>
                        <UpgradeInline
                            message="Design Studio is on the paid plans."
                            feature="design_studio"
                            reason="plan_locked"
                        />
                        {exportRow}
                    </>
                ) : (
                    <>
                        {/* ── ⚠️ Not offered while the thread is showing ──
                                This re-runs the authoring job from the STORED
                                brief, and in chat mode that brief is not on
                                screen. A button labelled "Rewrite with AI",
                                sitting under ten minutes of conversation, is
                                read as "apply what we just discussed" — and it
                                would instead discard every one of those changes
                                and re-author from a sentence the user can no
                                longer see. The thread rewrites the film itself,
                                and keeps the revisions. */}
                        {/* ── Render lives in the page header ───────────
                            Moved out of this panel: it is the one
                            high-stakes action on the screen and it belongs
                            where the screen's other page-level actions
                            are, not at the foot of the conversation where
                            it sat under whatever the user last typed. Its
                            row went with it — an empty flex row is still a
                            gap. */}
                        {!showChat && (
                            <View style={styles.row}>
                                <Pressable
                                    onPress={onAuthor}
                                    disabled={submitting || authoring}
                                    style={({ pressed }) => [
                                        styles.primaryBtn,
                                        (pressed || submitting || authoring) && styles.dim,
                                    ]}
                                    accessibilityRole="button"
                                >
                                    <Text style={styles.primaryLabel}>
                                        {authoring ? "Writing…" : written ? "Rewrite with AI" : "Write with AI"}
                                    </Text>
                                </Pressable>
                            </View>
                        )}

                        {/* ── "Try preparing again" moved ─────────────────
                            It used to sit here, at the foot of the column
                            under the composer, which on this screen is
                            below the fold and past the thing the user is
                            actually using. It is now in the notice directly
                            above the composer, beside the sentence saying
                            what failed — the action and the reason in one
                            place, where they are both read. */}

                        {/* The export. A linked design also lands on its post
                            automatically, but the file itself is what a
                            standalone design has, so it is reachable here
                            either way rather than only through the post. */}
                        {exportRow}

                        {/* Where the film lands. One line, not three: it
                            says where the film is now, and the three answers
                            are genuinely different places to be.

                            The middle one is the one that used to be wrong.
                            It said only that the EXPORT would land on the
                            post, which was true while a post could show
                            nothing but a rendered file. The post now plays
                            the film as written — so a user told to render
                            before their post has media was being told to
                            spend money for something they already had. */}
                        {linkedToContent && (
                            <Text style={styles.note}>
                                {renderUrl
                                    ? "Added to the linked post."
                                    : previewUrl
                                      ? "Playing on the linked post — the export lands there too."
                                      : "Linked to a post — it appears there as soon as it is written."}
                            </Text>
                        )}

                        {!written && (
                            <Text style={styles.note}>
                                Writing a film is by far the most expensive thing on this
                                screen: it drafts the film, runs the renderer's gate on it and
                                repairs what the gate refuses, so one film can use a large part
                                of a month's allowance — not a few chat messages' worth.
                                Previewing it afterwards is free.
                            </Text>
                        )}

                        {freeExportNote}

                        {(tokenState === "critical" || tokenState === "low") && (
                            <Text style={styles.note}>
                                {exportIsFree
                                    ? "Running low on AI tokens — writing spends from the wallet. Previewing does not, and neither does exporting this one."
                                    : "Running low on AI tokens — writing and rendering spend from the same wallet, and writing is the larger of the two. Previewing does not."}
                            </Text>
                        )}
                    </>
                )}
            </View>
            )}
        </View>
    );
};

export default StudioBriefPanel;

function useStyles(colors: ReturnType<typeof Colors>) {
    return useMemo(
        () =>
            StyleSheet.create({
                root: { flex: 1, backgroundColor: colors.card },
                body: { padding: 14, gap: 10 },
                // The status line sits above whichever of the two fills the
                // panel, so it reads the same in both.
                statusStrip: { paddingHorizontal: 14, paddingTop: 14, paddingBottom: 10 },
                // The thread brings its own scrolling; it takes the space and
                // is never nested in a ScrollView, which would give it two.
                chat: { flex: 1, minHeight: 0 },
                statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
                dot: {
                    width: 7,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: colors.green,
                },
                dotBusy: { backgroundColor: colors.yellow },
                dotBad: { backgroundColor: colors.red },
                statusText: { flex: 1, fontSize: fs(11), lineHeight: lh(17), color: colors.textSecondary },
                statusBad: { color: colors.text },
                label: {
                    fontSize: fs(12),
                    lineHeight: lh(18),
                    fontWeight: "700",
                    color: colors.text,
                    marginTop: 2,
                },
                input: {
                    minHeight: 120,
                    borderRadius: 12,
                    padding: 12,
                    textAlignVertical: "top",
                    color: colors.text,
                    fontSize: fs(12),
                    lineHeight: lh(18),
                    backgroundColor: colors.tag,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 3,
                    shadowOpacity: 0.04,
                    elevation: 1,
                },
                note: {
                    fontSize: fs(10),
                    lineHeight: lh(15),
                    color: colors.textSecondary,
                    textAlign: "center",
                },
                actions: {
                    padding: 14,
                    gap: 8,
                    backgroundColor: colors.card,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: -4 },
                    shadowRadius: 8,
                    shadowOpacity: 0.05,
                    elevation: 4,
                },
                row: { flexDirection: "row", gap: 8 },
                primaryBtn: {
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 12,
                    borderRadius: 999,
                    backgroundColor: colors.primary,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 4 },
                    shadowRadius: 12,
                    shadowOpacity: 0.35,
                    elevation: 4,
                },
                primaryLabel: {
                    fontSize: fs(13),
                    lineHeight: lh(19),
                    fontWeight: "700",
                    color: colors.onPrimary,
                },
                secondaryBtn: {
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 12,
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.text, 0.08),
                },
                secondaryLabel: {
                    fontSize: fs(13),
                    lineHeight: lh(19),
                    fontWeight: "700",
                    color: colors.text,
                },
                dim: { opacity: 0.55 },
                exportBtn: {
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 10,
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.primary, 0.12),
                },
                exportLabel: {
                    fontSize: fs(12),
                    lineHeight: lh(18),
                    fontWeight: "700",
                    color: colors.primary,
                },
                linkAction: {
                    fontSize: fs(11),
                    lineHeight: lh(17),
                    fontWeight: "600",
                    color: colors.primary,
                    textAlign: "center",
                },
            }),
        [colors]
    );
}
