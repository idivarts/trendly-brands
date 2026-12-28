import type { ContentOrigin } from "@/shared-constants/analytics-events";
import { track } from "@/shared-libs/utils/analytics";
import { goToConnectedAccounts } from "@/utils/social-navigation";
import { askStudioToOpenDesign } from "@/utils/studio-shell/shell";
import { CONTENT_TYPE_LABELS, ContentType } from "@/components/content-calendar/types";
import ContentCommentsPanel from "@/components/contents/ContentCommentsPanel";
import ContentActionsMenu from "@/components/contents/detail/ContentActionsMenu";
import ContentBriefFields from "@/components/contents/detail/ContentBriefFields";
import HandoffCard from "@/components/contents/detail/HandoffCard";
import SectionLabel from "@/components/contents/detail/SectionLabel";
import { MEDIA_SPEC } from "@/components/contents/detail/media-spec";
import MediaStage from "@/components/contents/detail/MediaStage";
import NoSocialsModal from "@/components/contents/detail/NoSocialsModal";
import PostingSummary from "@/components/contents/detail/PostingSummary";
import PreviewPanel from "@/components/contents/detail/PreviewPanel";
import PublishModal from "@/components/contents/detail/PublishModal";
import { PublishReadinessInput } from "@/components/contents/detail/publish-readiness";
import { usePublishGate } from "@/components/contents/detail/use-publish-gate";
import {
    composeScheduledAt,
    isScheduleInPast,
} from "@/components/contents/detail/schedule-presets";
import PublishStatusPanel from "@/components/contents/detail/PublishStatusPanel";
import ScriptEditor from "@/components/contents/detail/ScriptEditor";
import ViralityPanel from "@/components/contents/detail/ViralityPanel";
import { sameScript } from "@/components/contents/detail/script-stats";
import HookLadderCard from "@/components/contents/detail/HookLadderCard";
import UnsavedChangesModal from "@/components/contents/detail/UnsavedChangesModal";
import PlatformOptionsSection from "@/components/contents/detail/platform-fields/PlatformOptionsSection";
import VariationEditor from "@/components/contents/detail/VariationEditor";
import VariationModal from "@/components/contents/detail/VariationModal";
import VariationTabs, { EditableTab, VariationTab } from "@/components/contents/detail/VariationTabs";
import { MOCK_CONTENT_ITEMS } from "@/components/contents/mock-data";
import PostPerformance from "@/components/contents/PostPerformance";
import {
    CONTENT_STATUS_LABELS,
    ContentStatus,
    PlatformOptions,
    PUBLISH_PIPELINE_STATUSES,
    ScheduleMode,
    SocialDestination,
    contentStatusColors,
    isLockedStatus,
} from "@/components/contents/types";
import { cutStatesByPlatform } from "@/components/designs/design-cuts";
import { useDesignCuts } from "@/components/designs/use-design-cuts";
import { useSidebarCollapsed } from "@/components/drawer-layout/sidebar-collapsed-context";
import AIChatPanel, { AIChatControls } from "@/components/shared/AIChatPanel";
import { Focus, FocusArea } from "@/types/focus";
import AIGeneratingHint from "@/components/shared/AIGeneratingHint";
import { PanelComment } from "@/components/shared/CommentsPanel";
import FloatingPromptInput from "@/components/shared/FloatingPromptInput";
import RightPanelFab from "@/components/shared/RightPanelFab";
import RightSidePanel, { RightPanelMode } from "@/components/shared/RightSidePanel";
import ShareModal from "@/components/sharing/ShareModal";
import { View } from "@/components/theme/Themed";
import PageHeader from "@/components/ui/page-header";
import { SOCIAL_PLATFORM_MAP } from "@/constants/Socials";
import { useBrandContext } from "@/contexts/brand-context.provider";
import { socialAccountLabel, useBrandSocialContext } from "@/contexts/brand-social-context.provider";
import { useSubscribeNudge } from "@/contexts/subscribe-nudge-context.provider";
import { useEntitlements } from "@/hooks/use-entitlements";
import { useBreakpoints } from "@/hooks";
import { LiveContent, LiveContentVariation } from "@/hooks/use-ai-chat";
import { CaptionVariant, HashtagGroup, useAIGenerate } from "@/hooks/use-ai-generate";
import { useContents } from "@/hooks/use-contents";
import {
    DeletePostModal,
    type LinkedDesignChoice,
} from "@/components/contents/detail/DeletePostModal";
import { useContentVariations } from "@/hooks/use-content-variations";
import { useStrategies } from "@/hooks/use-strategies";
import AppLayout from "@/layouts/app-layout";
import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import { isFormatPlatformCompatible } from "@/shared-libs/firestore/trendly-pro/constants/content-format";
import { ALL_PLATFORMS, Platform as ContentPlatform, PlatformEnum } from "@/shared-libs/firestore/trendly-pro/constants/platform";
import { variationSpecForPlatform } from "@/shared-libs/firestore/trendly-pro/constants/platform-fields";
import { effectiveContentForPlatform, VariationOverridableField } from "@/shared-libs/firestore/trendly-pro/models/variations";
import { newDesignBody, pickDesignForContent, renderedFilmKey } from "@/components/contents/detail/design-v3";
import { HttpError, HttpWrapper } from "@/shared-libs/utils/http-wrapper";
import { useConfirmationModel } from "@/shared-uis/components/ConfirmationModal";
import Toaster from "@/shared-uis/components/toaster/Toaster";
import Colors from "@/shared-uis/constants/Colors";
import {
    faCalendarXmark,
    faCheck,
    faCommentDots,
    faEye,
    faLock,
    faMagicWandSparkles,
    faPaperPlane,
    faRobot,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { deleteField } from "firebase/firestore";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
} from "react-native";
import { fs, lh } from "@/constants/Typography";

// ─── Main Screen ─────────────────────────────────────────────────────────────

// Convert a *local-midnight* Date (what the date picker produces) into the
// epoch for that same calendar day at UTC midnight — the convention every
// content writer uses for `postingTimeStamp` (see toIContent / calendar drag).
// Using date.toISOString() here would be wrong: in a positive-offset timezone
// (e.g. IST) local midnight is the *previous* day in UTC, shifting the stored
// day back by one.
const localDateToUtcMidnight = (d: Date): number =>
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());

// Order-sensitive equality for two attachment lists (by media URL), so the AI
// image reconciliation can no-op when the server state already matches local.
const sameAttachments = (a: Attachment[], b: Attachment[]): boolean => {
    if (a.length !== b.length) return false;
    const key = (x: Attachment) => x.imageUrl ?? x.playUrl ?? x.appleUrl ?? "";
    for (let i = 0; i < a.length; i++) {
        if (key(a[i]) !== key(b[i])) return false;
    }
    return true;
};

const CreateContentScreen = () => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    // Auto-collapse the web drawer rail on open so the content editor gets the
    // full width. Applied once on mount (xl only); the user can re-expand manually after.
    const { setCollapsed: setSidebarCollapsed } = useSidebarCollapsed();
    useEffect(() => {
        if (xl) setSidebarCollapsed(true);
        // Run strictly once on mount; never fight a later manual toggle.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const {
        contentId,
        title: paramTitle,
        idea: paramIdea,
        type: paramType,
        date: paramDate,
        tab: paramTab,
        origin: paramOrigin,
    } = useLocalSearchParams<{
        contentId: string;
        title?: string;
        idea?: string;
        type?: string;
        date?: string;
        tab?: string;
        origin?: string;
    }>();
    const styles = useStyles(colors, xl);

    // Where this doc was opened from. Knowing a content doc was opened says
    // little; knowing it came from the calendar rather than the list is the
    // difference between planning and browsing. Reported once per contentId so
    // a re-render or a tab switch does not re-count the visit.
    const openedRef = useRef<string | null>(null);
    useEffect(() => {
        if (!contentId || openedRef.current === contentId) return;
        openedRef.current = contentId;
        const origin: ContentOrigin =
            paramOrigin === "calendar" ||
            paramOrigin === "ai_chat" ||
            paramOrigin === "deep_link"
                ? paramOrigin
                : "contents_list";
        track("content_opened", { origin });
    }, [contentId, paramOrigin]);

    const router = useRouter();
    const { items, addContent, updateContent, deleteContent } = useContents();
    const {
        variations,
        byPlatform: variationByPlatform,
        variationsDirty,
        createVariations,
        setOverride,
        resetField,
        setPlatformOptions: setVariationPlatformOptions,
        deleteVariation,
        saveVariations,
    } = useContentVariations(contentId ?? null);
    const { strategies } = useStrategies();
    const { socialAccounts } = useBrandSocialContext();
    const { selectedBrand, hasCapability } = useBrandContext();
    const { maybeNudge, markAhaMoment } = useSubscribeNudge();
    const { tokens, maxPostsPerMonth } = useEntitlements();
    // Pre-publish validation: scroll-to + highlight the field that blocks publishing.
    const { scrollRef, onSectionLayout, highlighted, checkBeforePublish } = usePublishGate();
    const { openModal } = useConfirmationModel();

    // Resolve the live item from the real contents list first; fall back to
    // mock data so demo/test contentIds still work in dev.
    const seedItem = useMemo(
        () =>
            items.find((i) => i.id === contentId) ??
            MOCK_CONTENT_ITEMS.find((i) => i.id === contentId) ??
            null,
        [items, contentId]
    );

    const [title, setTitle] = useState(seedItem?.title ?? paramTitle ?? "");
    const [idea, setIdea] = useState(seedItem?.idea ?? paramIdea ?? "");
    const [date, setDate] = useState<Date>(
        seedItem?.date
            ? new Date(seedItem.date + "T00:00:00")
            : paramDate
                ? new Date(paramDate + "T00:00:00")
                : new Date()
    );
    const [status, setStatus] = useState<ContentStatus>(seedItem?.status ?? "draft");
    const [caption, setCaption] = useState(seedItem?.caption ?? "");
    const [hashtags, setHashtags] = useState(seedItem?.hashtags ?? "");
    const [script, setScript] = useState(seedItem?.script ?? "");
    const [imagePrompt, setImagePrompt] = useState(seedItem?.imagePrompt ?? "");
    const [attachments, setAttachments] = useState<Attachment[]>(seedItem?.attachments ?? []);
    const [destinations, setDestinations] = useState<SocialDestination[]>(seedItem?.destinations ?? []);
    const [platformOptions, setPlatformOptions] = useState<PlatformOptions>(seedItem?.platformOptions ?? {});
    const [scheduleMode, setScheduleMode] = useState<ScheduleMode>(seedItem?.scheduleMode ?? "scheduled");
    const [publishing, setPublishing] = useState(false);
    const [unscheduling, setUnscheduling] = useState(false);
    const [scriptAiPrompt, setScriptAiPrompt] = useState("");
    const [timeOfPosting, setTimeOfPosting] = useState(seedItem?.timeOfPosting ?? "");
    // The platforms this content is planned for (publishing intent). Editable
    // from the Content details modal; hydrated from the live item below.
    const [targetPlatforms, setTargetPlatforms] = useState(seedItem?.platforms ?? []);
    const [showVariationModal, setShowVariationModal] = useState(false);
    const [showPublishModal, setShowPublishModal] = useState(false);
    const [showNoSocialsModal, setShowNoSocialsModal] = useState(false);
    const [showLeaveConfirm, setShowLeaveConfirm] = useState(false);
    const [showShareModal, setShowShareModal] = useState(false);

    // Firestore items arrive after first render. Hydrate local form state the
    // first time the real item shows up for this contentId. Tracked per-id so
    // navigating to a different content reseeds the form, but subsequent edits
    // on the same id aren't clobbered by snapshot replays.
    const hydratedForRef = useRef<string | null>(null);
    useEffect(() => {
        if (!seedItem) return;
        if (hydratedForRef.current === seedItem.id) return;
        hydratedForRef.current = seedItem.id;

        setTitle(seedItem.title ?? "");
        setIdea(seedItem.idea ?? "");
        setStatus(seedItem.status ?? "draft");
        setCaption(seedItem.caption ?? "");
        setHashtags(seedItem.hashtags ?? "");
        setScript(seedItem.script ?? "");
        setImagePrompt(seedItem.imagePrompt ?? "");
        setAttachments(seedItem.attachments ?? []);
        setDestinations(seedItem.destinations ?? []);
        setPlatformOptions(seedItem.platformOptions ?? {});
        setScheduleMode(seedItem.scheduleMode ?? "scheduled");
        setTimeOfPosting(seedItem.timeOfPosting ?? "");
        setTargetPlatforms(seedItem.platforms ?? []);
        if (seedItem.date) {
            setDate(new Date(seedItem.date + "T00:00:00"));
        }
        // Freshly hydrated state is "clean" — skip the next dirty-watch tick.
        skipDirtyRef.current = true;
        setDirty(false);
    }, [seedItem]);

    // ── The AI's own script edits ───────────────────────────────────────────
    // `update_script` writes Firestore directly (every server tool does), and
    // the hydration above is one-shot per content id — so without this the
    // edit would be invisible until a reload, and the next Save would overwrite
    // it with the stale local copy.
    //
    // Adopted only when the local script still matches what the server had
    // before the write. If the user has been typing, their text stands and the
    // new version is offered instead: a background write must never silently
    // discard what someone is in the middle of writing.
    const scriptRef = useRef(script);
    useEffect(() => {
        scriptRef.current = script;
    }, [script]);
    const serverScriptRef = useRef<string | null>(null);
    const [aiScriptUpdate, setAiScriptUpdate] = useState<string | null>(null);
    useEffect(() => {
        if (!seedItem) return;
        const incoming = seedItem.script ?? "";
        if (serverScriptRef.current === null) {
            serverScriptRef.current = incoming;
            return;
        }
        if (incoming === serverScriptRef.current) return;
        const prevServer = serverScriptRef.current;
        serverScriptRef.current = incoming;
        // Compared by visible text, not by string: the rich-text editor
        // reformats the markup it is handed, so an untouched script stops
        // matching the server's bytes within a render and every AI edit would
        // queue behind a conflict prompt nobody needed.
        if (sameScript(scriptRef.current, prevServer)) {
            setScript(incoming);
            skipDirtyRef.current = true;
            setDirty(false);
            setAiScriptUpdate(null);
        } else {
            setAiScriptUpdate(incoming);
        }
    }, [seedItem?.script, seedItem]);

    const acceptAiScript = useCallback(() => {
        setAiScriptUpdate((pending) => {
            if (pending !== null) {
                setScript(pending);
                // What was just adopted IS what is stored, so the editor must
                // not go on claiming unsaved changes for a save that already
                // happened on the server.
                skipDirtyRef.current = true;
                setDirty(false);
            }
            return null;
        });
    }, []);

    // Publish-pipeline statuses are backend-driven and arrive out-of-band — the
    // publish worker updates the doc over SQS, so the transitions
    // publishing → posted / partially_failed / failed land after the one-shot
    // hydration above has already fired. Mirror just those transitions into local
    // state so the badge, the per-social panel, and the lock state track the live
    // document without clobbering in-progress manual edits.
    useEffect(() => {
        const live = seedItem?.status as ContentStatus | undefined;
        if (!live || live === status) return;
        if (PUBLISH_PIPELINE_STATUSES.includes(live)) {
            // ⭐ Activation, reported on the REAL outcome. The publish request
            // only queues the job, so firing at the button would have counted
            // every attempt as a success — including ones that later failed.
            // "publishing" is the in-flight state, so only terminal ones count.
            if (live === "posted" || live === "partially_failed" || live === "failed") {
                const results = seedItem?.publishResults ?? [];
                const failed = results
                    .filter((r) => r.status === "failed")
                    .map((r) => r.platform);
                track("content_published", {
                    platforms: results.length
                        ? results.map((r) => r.platform)
                        : destinations.map((d) => d.platform),
                    mode: "now",
                    success: live === "posted",
                    failed_platforms: failed.length ? failed : undefined,
                    failure_reason: live === "failed" ? "all_destinations_failed" : undefined,
                });
            }
            setStatus(live);
            skipDirtyRef.current = true;
            setDirty(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [seedItem?.status]);

    // A render — Design Stage, a composition, Design Studio v3, or one baked
    // in Trendly Studio — writes the video and the new attachments straight to
    // the content doc, out-of-band from the one-shot
    // hydration above. Mirror the new attachments into local state the moment the
    // baked cover changes, so MediaStage + the Preview panel show the render
    // immediately instead of only after a page refresh. Baselined on first load so
    // an existing render doesn't clobber anything, and treated as clean (the doc is
    // already saved, so this isn't an unsaved edit).
    const seenRenderRef = useRef<string | undefined>(undefined);
    const renderBaselinedRef = useRef(false);
    useEffect(() => {
        if (!seedItem) return;
        // EVERY pointer, not the first non-empty one. Three generations of the
        // editor each bake to their own field, so a `??` chain hides a render
        // that lands on a later field while an earlier one is already set —
        // which is exactly how a v3 render showed on the page (MediaStage reads
        // the document) while the publish gate still said "a reel needs a
        // video" (the gate reads this local attachments copy).
        const renderKey = renderedFilmKey(seedItem);
        if (!renderBaselinedRef.current) {
            seenRenderRef.current = renderKey;
            renderBaselinedRef.current = true;
            return;
        }
        if (renderKey !== "" && renderKey !== seenRenderRef.current) {
            seenRenderRef.current = renderKey;
            setAttachments(seedItem.attachments ?? []);
            skipDirtyRef.current = true;
            setDirty(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        seedItem,
        seedItem?.designRef?.renderUrl,
        seedItem?.compositionRef?.renderUrl,
        seedItem?.designV3Ref?.renderUrl,
    ]);

    // ── Unsaved-changes (dirty) tracking ─────────────────────────────────────
    const [dirty, setDirty] = useState(false);
    const skipDirtyRef = useRef(true);
    useEffect(() => {
        // Locked content (scheduled / publishing / posted / partially-published)
        // cannot be edited, so it can never legitimately be dirty — never flag it
        // (no Unsaved-Changes prompt on back). Also clear any stale dirty flag the
        // moment it locks.
        if (isLockedStatus(status)) {
            skipDirtyRef.current = false;
            setDirty(false);
            return;
        }
        if (skipDirtyRef.current) {
            skipDirtyRef.current = false;
            return;
        }
        setDirty(true);
    }, [title, idea, caption, hashtags, script, imagePrompt, status, timeOfPosting, attachments, destinations, platformOptions, scheduleMode, date, targetPlatforms]);

    // ── Right side panel (comments + AI chat) ────────────────────────────────
    // On web (xl) the AI chat panel opens by default; on mobile it stays collapsed.
    const [rightPanelMode, setRightPanelMode] = useState<RightPanelMode>(xl ? "chat" : "none");
    const [chatFocusItems, setChatFocusItems] = useState<Focus[]>([]);
    // Measured width of the split row — feeds the RightSidePanel resize bounds.
    const [splitWidth, setSplitWidth] = useState(0);

    const handleSendToChat = useCallback((text: string) => {
        const focusText = text.length > 80 ? text.slice(0, 80) + "…" : text;
        setChatFocusItems((prev) => [
            ...prev,
            { id: `focus-${Date.now()}`, focusText, focusArea: { type: "content", contentId, title } },
        ]);
        setRightPanelMode("chat");
    }, [contentId, title]);

    // Auto-send channel for the AI chat (used by "Ask AI to apply" in the Design
    // Stage): queues a message that AIChatPanel sends once the thread is ready.
    const [pendingChatMessage, setPendingChatMessage] = useState<string | undefined>(undefined);
    // Images that must ride along with `pendingChatMessage` — the composer's
    // reference tray. Cleared with the message, by the same callback.
    const [pendingChatImages, setPendingChatImages] = useState<string[] | undefined>(undefined);

    // "Ask AI to apply" on a selected design element: attach the structured focus
    // and auto-send the instruction as the actual message.
    const handleAskAI = useCallback((instruction: string, focus: Focus) => {
        setChatFocusItems((prev) => [...prev, focus]);
        setPendingChatMessage(instruction);
        setRightPanelMode("chat");
    }, []);

    // A fix from the virality panel. It goes through the chat rather than
    // rewriting the script in place: the editor holds the script in local state
    // here, so a silent server-side repair would leave Firestore and the screen
    // holding different scripts until a reload. The chat already applies edits
    // through a path that keeps both in step, and the user sees what changed.
    const handleScriptFix = useCallback((instruction: string) => {
        handleAskAI(instruction, {
            id: `focus-${Date.now()}`,
            focusText: "Script",
            focusArea: { type: "content", contentId, title },
        });
    }, [handleAskAI, contentId, title]);

    // "Focus" on a design element: just attach it to the chat (no message sent),
    // so the user's next message is scoped to that element.
    const handleFocusElement = useCallback((focus: Focus) => {
        setChatFocusItems((prev) => [...prev, focus]);
        setRightPanelMode("chat");
    }, []);

    // The chat panel's header actions, lifted so the Design Studio's brief step
    // can force a NEW conversation rather than appending the brief to whatever
    // thread happened to be open.
    const chatControlsRef = useRef<AIChatControls | null>(null);
    const handleChatControls = useCallback((c: AIChatControls) => {
        chatControlsRef.current = c;
    }, []);

    // ── Designing happens in the Design Studio ──────────────────────────────
    //
    // The centre column used to be taken over by a DesignStage, an editor for a
    // design that was ONE html document with N [data-slide] nodes inside it.
    // That shape is why it could not reorder a scene, delete one, or regenerate
    // scene four — "scene" was a node in a file. The studio makes a scene a
    // document, so all of that is ordinary, and it has its own route.
    //
    // ⚠️ NOTHING NAVIGATES THE USER THERE BY ITSELF. The takeover used to
    // open when the AI produced a revision, which was reasonable while it was
    // a panel in this screen and is not as a route change: a user typing in
    // the caption field would be thrown onto another screen by a background
    // turn finishing. Opening the studio is always a press — see
    // `openStudio` below, which is where that press goes now.

    // The brief typed on the empty canvas: open a fresh AI thread, seed it with
    // the brief as the first message, and let the normal chat flow take over.
    // Status and platforms write straight through, like the soundtrack already
    // does. They are single-tap settings, not prose: tapping "Approved" and
    // then having to find Save is a second step for a decision already made,
    // and a tab switch in between would quietly lose it. Local state still
    // updates so the control responds immediately.
    //
    // Only for content that EXISTS in Firestore. `seedItem` falls back to
    // MOCK_CONTENT_ITEMS, so it is truthy for a mock id and for a draft that
    // has never been saved — and updateDoc on a document that is not there
    // throws NOT_FOUND. updateContent does not catch, so the first version of
    // this wrote nothing and said nothing. Unsaved content still saves the
    // ordinary way: the dirty effect has already flagged it.
    const isPersisted = useMemo(
        () => !!contentId && items.some((i) => i.id === contentId),
        [contentId, items]
    );

    const autoSave = useCallback(
        (changes: Parameters<typeof updateContent>[1], what: string) => {
            if (!contentId || !isPersisted) return false;
            // The change is already on its way to Firestore, so the dirty effect
            // about to run for it must not flag the page. Without this the
            // header flipped to "Save" the moment you tapped a status — the
            // value WAS stored, the page just said it was not, which is the
            // same thing from where the user is sitting.
            skipDirtyRef.current = true;
            Promise.resolve(updateContent(contentId, changes)).catch((e) => {
                // Never silent: a failure belongs in the log, and the page is
                // marked dirty again so Save is still the backstop.
                console.warn(`auto-save ${what} failed`, e);
                setDirty(true);
            });
            return true;
        },
        [contentId, isPersisted, updateContent]
    );

    const handleStatusChange = useCallback(
        (next: ContentStatus) => {
            setStatus(next);
            autoSave({ status: next as any }, "status");
        },
        [autoSave]
    );

    const handlePlatformsChange = useCallback(
        (next: ContentPlatform[]) => {
            setTargetPlatforms(next);
            autoSave({ platforms: next }, "platforms");
        },
        [autoSave]
    );


    // "Send to AI" on a comment: attach a structured comment focus (inheriting
    // whatever the comment itself is anchored to — e.g. a design element) and
    // open the chat. The user types their ask; the reference travels with it.
    const handleCommentToChat = useCallback((comment: PanelComment) => {
        const focusArea: FocusArea = {
            type: "comment",
            commentId: comment.id,
            text: comment.text,
            inherits: comment.focusArea,
        };
        const focusText = `Comment: "${(comment.text || "").slice(0, 60)}"`;
        setChatFocusItems((prev) => [...prev, { id: `focus-${Date.now()}`, focusText, focusArea }]);
        setRightPanelMode("chat");
    }, []);

    // `magicTarget` drives ONLY the prompt modal (which field's prompt is open).
    // `magicPlatform` remembers which editor the modal was opened from — "generic"
    // or a specific platform variation — so the result is applied to the right
    // place even if the user switches tabs while it generates.
    // The in-flight state is tracked per-field below (keyed by the target editor)
    // so the modal can close the instant the prompt is submitted while generation
    // continues in the background — caption and hashtags can even generate
    // concurrently, and only the originating tab shows the spinner.
    const [magicTarget, setMagicTarget] = useState<"caption" | "hashtags" | null>(null);
    const [magicPlatform, setMagicPlatform] = useState<EditableTab>("generic");
    // Which editor a caption/hashtag generation is running for ("generic" | a
    // platform), or null when idle. Drives the per-tab spinner + result routing.
    const [captionGenTarget, setCaptionGenTarget] = useState<EditableTab | null>(null);
    const [hashtagGenTarget, setHashtagGenTarget] = useState<EditableTab | null>(null);
    const [isGeneratingScript, setIsGeneratingScript] = useState(false);
    const [isGeneratingImage, setIsGeneratingImage] = useState(false);

    const contentType = (seedItem?.type ?? paramType ?? "post") as ContentType;

    // ── Into Design Studio v3 ────────────────────────────────────────────
    // A design is no longer a mode of this screen. In v2 it was a document
    // stored UNDER the content, so "the studio" was a route keyed by the
    // content id and there was nothing to look up. A v3 design is its own
    // document that carries a `contentId`, which means a post can have none,
    // one, or several — so opening the studio from here is a lookup, and a
    // creation when the lookup comes back empty.
    //
    // The design is created BEFORE navigating, rather than letting the studio
    // create one on arrival. Two reasons: the canvas has to come from this
    // content's type (a square post must not get a vertical film), and the
    // link has to exist for the post to be able to show the film at all.
    // A REF, not state. Two presses in the same React batch both read the same
    // state value, so a double-tap on the Design with AI card ran the lookup
    // twice, created two designs, and left the post pointing at whichever POST
    // answered last — not necessarily the one the studio then opened. A ref is
    // read and set synchronously, which is the only thing that closes that
    // window. Keeping it out of the callback's deps also makes `openStudio`
    // stable, which matters because the ⋯ menu memoises it.
    const openingStudio = useRef(false);
    // ⚠️ A SECOND flag, for the pixels, and it does not replace the ref above.
    // The ref is read and set synchronously, which is the only thing that
    // closes the double-tap window — but a ref causes no re-render, so the
    // press had no visible effect at all while two requests ran. State alone
    // cannot guard the race; a ref alone cannot show it. Both.
    const [openingDesign, setOpeningDesign] = useState(false);
    const openStudio = useCallback(async () => {
        const brandId = selectedBrand?.id;
        if (!contentId || !brandId || openingStudio.current) return;
        openingStudio.current = true;
        setOpeningDesign(true);
        try {
            const base = `/api/design/brands/${brandId}/designs`;
            const found = await HttpWrapper.fetch(
                `${base}?contentId=${encodeURIComponent(contentId)}`,
                { method: "GET" }
            );
            const list = await found.json();
            let id = pickDesignForContent(list?.designs);
            if (!id) {
                const made = await HttpWrapper.fetch(base, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify(newDesignBody(contentType, contentId, title)),
                });
                id = (await made.json())?.design?.id ?? null;
            }
            if (!id) {
                // Answered, but with no id — so there is nowhere to send the
                // user. Saying so beats a press that does nothing, because a
                // dead press gets pressed again and every press can leave
                // another design behind.
                Toaster.error("Couldn't open Design Studio", "Please try again.");
                return;
            }
            /*
             * Inside the Trendly Studio desktop window the design opens in
             * the native studio instead, which is a better editor and the
             * whole reason that window exists.
             *
             * This used to ask AND navigate. The redundancy was deliberate —
             * by this line a design has been FOUND OR CREATED, so a press
             * that does nothing is a press that gets pressed again and
             * leaves another design behind — but it meant the web design
             * editor loaded every time, underneath the native one, and on a
             * slow connection it competed with the checkout the user was
             * actually waiting for. It was also visible: the web editor
             * appeared first and was replaced a moment later.
             *
             * So the host now answers, and the answer is what decides. True
             * means it has the design and has already put its own "opening…"
             * screen up. False covers every case where nothing is listening
             * — a browser, the native bundle, a desktop build older than
             * this message — and falls through to navigating exactly as
             * before, so no press is ever dead.
             */
            if (await askStudioToOpenDesign(id)) return;
            // The object form is the typed API, but expo-router's route union
            // is GENERATED by the dev server and does not know about a file
            // until the next run — hence the cast.
            router.push({ pathname: "/designs/[designId]", params: { designId: id } } as never);
        } catch (err) {
            // The server's own reason, when it gave one. Every non-2xx comes
            // back as an HttpError, so a bare catch reported a refused
            // privilege or an exhausted plan as a connection problem — and
            // the Design with AI card is offered to any member who can see an
            // unlocked post, including one with view-only calendar rights.
            // "Check your connection" sends that person to look at their wifi.
            const reason =
                err instanceof HttpError
                    ? (err.data?.error as string | undefined) ?? `The server said no (${err.status}).`
                    : "Check your connection and try again.";
            Toaster.error("Couldn't open Design Studio", reason);
        } finally {
            openingStudio.current = false;
            // Left ON through a successful push would be the alternative, so
            // the card still reads as busy while the studio route mounts —
            // but this screen stays mounted behind the push, and coming BACK
            // to it would then show a card spinning for ever.
            setOpeningDesign(false);
        }
    }, [selectedBrand?.id, contentId, contentType, title, router]);
    const isReel = contentType === "reel";
    // Reel and landscape video are both "filmed" pieces: the script is an
    // optional production document, so it moves off the page into a modal opened
    // from the handoff card. `live` is script-only and keeps its inline editor.
    const isFilmed = contentType === "reel" || contentType === "video";
    const isTextPost = contentType === "text";
    const mediaSpec = MEDIA_SPEC[contentType];


    // Platforms a destination may use: the content's targeted platforms (or all,
    // for legacy docs with none) that also support the chosen format. This is the
    // single source for both the publish picker and destination pruning, and
    // replaces the old Instagram-only text-post special-case with the shared
    // platform↔format matrix.
    const allowedPlatforms = useMemo(() => {
        const base = targetPlatforms.length ? targetPlatforms : ALL_PLATFORMS;
        return new Set(base.filter((p) => isFormatPlatformCompatible(contentType, p)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [targetPlatforms.join(","), contentType]);

    // Only offer connected accounts whose platform the content is targeting.
    const publishableAccounts = useMemo(
        () => socialAccounts.filter((a) => allowedPlatforms.has(a.platform)),
        [socialAccounts, allowedPlatforms]
    );

    // Drop any destination whose platform is no longer allowed (e.g. the format
    // changed, or the platform isn't targeted). Platform-level so it doesn't
    // wipe destinations while connected socials are still loading.
    useEffect(() => {
        setDestinations((prev) => {
            const next = prev.filter((d) => allowedPlatforms.has(d.platform));
            return next.length === prev.length ? prev : next;
        });
    }, [allowedPlatforms]);

    // ── Per-platform variations ──────────────────────────────────────────────
    // A content targeting exactly ONE platform has no use for the Generic/variation
    // tab model — that single platform's options render inline on the main editor.
    const soloPlatform = targetPlatforms.length === 1 ? targetPlatforms[0] : null;

    // Active editor tab: "generic" (the shared base) or a platform variation.
    // ── The open tab lives in the URL ────────────────────────────────────────
    // ?tab=overview | generic | <platform>. Not component state: a tab you
    // cannot link to, reload into, or reach with the back button is a hidden
    // mode, and half this page's surface was behind one.
    //
    // "Content" is the fallback, so a bare URL opens the post — the job people
    // came for — rather than the brief.
    //
    // Validity is checked against the content's TARGET platforms, not against
    // the variation documents that exist. Creating a variation writes to
    // Firestore and selects the tab before the snapshot lands, so checking for
    // the doc bounced the user straight back to Content; VariationEditor
    // already renders an absent variation as fully inherited.
    const activeTab = useMemo<VariationTab>(() => {
        if (paramTab === "overview") return "overview";
        if (
            paramTab &&
            paramTab !== "generic" &&
            !soloPlatform &&
            (targetPlatforms as string[]).includes(paramTab)
        ) {
            return paramTab as ContentPlatform;
        }
        return "generic";
    }, [paramTab, targetPlatforms, soloPlatform]);

    const setActiveTab = useCallback(
        (tab: VariationTab) => {
            router.setParams({ tab });
        },
        [router]
    );

    // When the content targets exactly one platform, the generic editor IS that
    // platform's editor — so apply its caption limits / hashtag rules inline
    // (mirrors what the per-platform variation tab enforces). No solo platform →
    // permissive generic defaults so a multi-platform caption isn't clipped here.
    const soloSpec = useMemo(
        () => (soloPlatform ? variationSpecForPlatform(soloPlatform) : undefined),
        [soloPlatform]
    );
    const captionMaxLen = soloSpec?.captionMaxLen ?? 2200;
    // Reddit has no hashtags — hide the field entirely when it's the solo target.
    const showHashtags = soloPlatform !== PlatformEnum.Reddit;
    // Live hashtag count (recommended-max is a soft cap surfaced as a hint).
    const hashtagCount = useMemo(() => (hashtags.match(/#/g) ?? []).length, [hashtags]);

    // Existing variation platforms, in canonical order for stable tabs.
    const variationPlatforms = useMemo(() => {
        const present = new Set(variations.map((v) => v.platform));
        return ALL_PLATFORMS.filter((p) => present.has(p));
    }, [variations]);

    // Platforms whose per-platform options are edited OUTSIDE the publish modal —
    // a variation tab, or the solo platform's inline section — so ScheduleBar
    // hides its generic option fields for them.
    const optionsHandledElsewhere = useMemo(
        () => [...variationPlatforms, ...(soloPlatform ? [soloPlatform] : [])],
        [variationPlatforms, soloPlatform]
    );

    // Platforms the user may still add a variation for: the content's targeted
    // platforms that don't already have one.
    const availableForVariation = useMemo(
        () => targetPlatforms.filter((p) => !variationByPlatform[p]),
        [targetPlatforms, variationByPlatform]
    );

    const handleCreateVariations = useCallback(
        (platforms: ContentPlatform[]) => {
            createVariations(platforms, { platformOptions });
            if (platforms[0]) setActiveTab(platforms[0]);
        },
        [createVariations, platformOptions]
    );

    const handleSetOverride = useCallback(
        (field: VariationOverridableField, value: string) => {
            if (activeTab === "generic" || activeTab === "overview") return;
            setOverride(activeTab, field, value);
        },
        [activeTab, setOverride]
    );

    const handleResetField = useCallback(
        (field: VariationOverridableField) => {
            if (activeTab === "generic" || activeTab === "overview") return;
            resetField(activeTab, field);
        },
        [activeTab, resetField]
    );

    const handleSetVariationOptions = useCallback(
        (patch: Partial<PlatformOptions>) => {
            if (activeTab === "generic" || activeTab === "overview") return;
            setVariationPlatformOptions(activeTab, patch);
        },
        [activeTab, setVariationPlatformOptions]
    );

    const handleDeleteActiveVariation = useCallback(() => {
        if (activeTab === "generic" || activeTab === "overview") return;
        const platform = activeTab;
        const label = SOCIAL_PLATFORM_MAP[platform]?.label ?? platform;
        openModal({
            title: `Delete ${label} variation?`,
            description: `The ${label} version of this content will be removed. ${label} will publish the Generic content instead. This cannot be undone.`,
            confirmText: "Delete variation",
            cancelText: "Cancel",
            confirmAction: async () => {
                await deleteVariation(platform);
                setActiveTab("generic");
            },
        });
    }, [activeTab, deleteVariation, openModal]);

    const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
    const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Real AI generation hooks — backed by /api/ai + OpenRouter.
    const {
        captions: aiCaptions,
        captionLoading,
        generateCaption,
        hashtags: aiHashtags,
        hashtagLoading,
        generateHashtags,
        script: aiScript,
        scriptStreaming,
        generateScript,
        images: aiImages,
        imagesStreaming,
        generateImage,
    } = useAIGenerate();

    // Locked content: every edit + Save is disabled. A "scheduled" post can be
    // unlocked by unscheduling it (reverts to "approved"); "publishing" /
    // "posted" / "partially_failed" are backend-driven and stay locked. "failed"
    // (nothing went live) is intentionally NOT locked — the user fixes + retries.
    const locked = isLockedStatus(status);

    // Unsaved changes across BOTH the generic editor and any per-platform
    // variation the user has edited but not yet saved. Drives the Save button,
    // the Cmd/Ctrl+S shortcut, and the leave-confirmation guard.
    const anyDirty = dirty || variationsDirty;

    // Returns true when the content was persisted, false otherwise (no-op or
    // failure) — the unsaved-changes leave flow relies on this to decide whether
    // it's safe to navigate away. Persists the generic content and flushes every
    // pending variation edit together, so one Save covers the whole piece.
    const handleSave = useCallback(async (): Promise<boolean> => {
        if (!contentId || saveState === "saving" || locked) return false;
        setSaveState("saving");
        try {
            await updateContent(contentId, {
                title,
                description: idea,
                status: status as any,
                caption,
                hashtags,
                timeOfPosting,
                script,
                imagePrompt,
                attachments,
                platformOptions,
                platforms: targetPlatforms,
                postingTimeStamp: date ? localDateToUtcMidnight(date) : undefined,
                // Keep `source` honest: attachments that aren't a design render and
                // weren't generated are the user's own upload. The design and
                // generation lanes stamp themselves (Studio / backend).
                ...(attachments.length > 0 && !seedItem?.designRef && seedItem?.source !== "ai-image"
                    ? { source: "upload" as const }
                    : {}),
            });
            // Flush all pending per-platform variation edits in the same save.
            await saveVariations();
        } catch (e) {
            console.warn("Save error:", e);
            setSaveState("idle");
            return false;
        }
        setDirty(false);
        setSaveState("saved");
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(() => setSaveState("idle"), 2000);
        return true;
    }, [contentId, saveState, locked, updateContent, saveVariations, title, idea, status, caption, hashtags, timeOfPosting, script, imagePrompt, attachments, platformOptions, date, targetPlatforms, seedItem?.designRef, seedItem?.source]);

    // ── Cmd/Ctrl+S keyboard shortcut to save (web) ───────────────────────────
    // Intercept the browser's native "save page" so the shortcut saves the
    // content instead, with a toast for feedback. No-op when the content is
    // locked or there's nothing to save (but we still swallow the keypress so
    // the browser save dialog never appears).
    useEffect(() => {
        if (Platform.OS !== "web") return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "s") return;
            e.preventDefault();
            if (locked || saveState === "saving") return;
            if (!anyDirty) {
                Toaster.success("All changes saved");
                return;
            }
            handleSave().then((ok) => {
                if (ok) Toaster.success("Content saved");
                else Toaster.error("Couldn't save", "Please try again.");
            });
        };
        // Capture phase: a focused TextInput (esp. the multiline <textarea>) can
        // stop keydown from bubbling to window, which would swallow Cmd/Ctrl+S.
        // Capturing on the way down fires before any input can intercept it.
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [locked, anyDirty, saveState, handleSave]);

    // Publish now / schedule. Persists the latest edits + destinations to
    // Firestore so the backend reads fresh data, then calls the publish /
    // schedule endpoint (functions/trendly_v2 → internal/trendlyapis/publishing).
    //
    // ⚠️ `onlyDestinations` narrows the PUBLISH, never the post. It is the
    // ready subset of a post that cannot go out everywhere yet, and it travels
    // in the request body — `updateContent` below still writes the FULL
    // destination list, because that list is the post's own and the accounts
    // that are waiting have to still be on it when their cut lands. Narrowing
    // the field instead is what the modal used to do, and it dropped them for
    // good. Publish-now only: a scheduled subset would freeze a decision that
    // the scheduled time may well have undone.
    const handlePublish = useCallback(async (
        mode: ScheduleMode = scheduleMode,
        onlyDestinations?: string[]
    ) => {
        if (!contentId || publishing || destinations.length === 0 || locked) return;
        const brandId = selectedBrand?.id;
        if (!brandId) return;

        // Only ever applied to a live publish, and only when it really is a
        // subset — an empty list means "everything" to the backend, so sending
        // one would say nothing while looking like it said something.
        const only = mode === "now" ? (onlyDestinations ?? []).filter(Boolean) : [];
        // The destinations this request actually sends to, for the analytics
        // below: reporting the whole selection would overstate a partial send.
        const sentDestinations =
            only.length > 0
                ? destinations.filter((d) => only.includes(d.socialAccountId))
                : destinations;

        // Derive the precise publish epoch: "now" → current time; otherwise the
        // selected date combined with the chosen HH:MM (via the same
        // composeScheduledAt the modal's time controls use, so there is one
        // definition of what "the scheduled moment" is).
        let scheduledAt = Date.now();
        if (mode === "scheduled") {
            const at = composeScheduledAt(date, timeOfPosting);
            // Last line of defence. The modal won't let you select a past time
            // and the backend now rejects one, but a stale modal left open past
            // its own slot could still get here — and this used to go out as an
            // immediate, unconfirmed live publish.
            if (isScheduleInPast(at)) {
                Toaster.error(
                    "That time has already passed",
                    "Pick a later time, or choose Post now."
                );
                return;
            }
            scheduledAt = at.getTime();
        }

        // Persist the chosen mode so the saved content reflects how it went out.
        if (mode !== scheduleMode) setScheduleMode(mode);
        setPublishing(true);

        try {
            // 1. Persist current state so the backend publishes the latest content.
            await updateContent(contentId, {
                title,
                description: idea,
                caption,
                hashtags,
                script,
                imagePrompt,
                attachments,
                timeOfPosting,
                destinations,
                platformOptions,
                scheduleMode: mode,
                scheduledAt,
                postingTimeStamp: localDateToUtcMidnight(date),
            });
            // Flush pending per-platform variation edits too, so the backend
            // publishes the latest tailored content for each platform.
            await saveVariations();

            // 2. Trigger publish-now or schedule on the backend.
            // Publishing locally flips `status`, a watched dependency of the
            // dirty-tracking effect. Suppress that next run so the effect does
            // not re-flag the content as dirty after we've just saved + published
            // (mirrors handleUnschedule). Set BEFORE the setStatus calls so the
            // single batched re-render is the one that gets skipped.
            skipDirtyRef.current = true;
            if (mode === "now") {
                const res = await HttpWrapper.fetch(
                    `/api/v2/brands/${brandId}/contents/${contentId}/publish`,
                    only.length > 0
                        ? {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ onlyDestinations: only }),
                          }
                        : { method: "POST" }
                );
                if (!res.ok) throw new Error(`Publish failed (${res.status})`);
                // Publishing runs async on the backend (queued). Flip to
                // "publishing" — the per-social panel + final status arrive live
                // via the Firestore listener (see the pipeline-status effect).
                setStatus("publishing");
            } else {
                const res = await HttpWrapper.fetch(
                    `/api/v2/brands/${brandId}/contents/${contentId}/schedule`,
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ scheduledAt }),
                    }
                );
                if (!res.ok) throw new Error(`Schedule failed (${res.status})`);
                setStatus("scheduled");
            }
            setDirty(false);
            setShowPublishModal(false);
            // ⭐ Activation. Emitted only after a confirmed success, for the same
            // reason markAhaMoment is — a failed publish must not look like one.
            // Only the scheduled case is complete at this point. A "now"
            // publish is merely QUEUED here — its content_published is emitted
            // by the pipeline-status effect above, once the worker reports the
            // real per-destination outcome.
            if (mode === "scheduled") {
                track("content_scheduled", { platforms: destinations.map((d) => d.platform) });
            }
            // Aha-moment: the user has shipped their first post. Marked after a
            // confirmed success so a failed publish never counts.
            markAhaMoment("post_scheduled");
        } catch (e) {
            // The request itself failed, so nothing was queued and the pipeline
            // listener will never report an outcome — record the failure here.
            track("content_published", {
                platforms: sentDestinations.map((d) => d.platform),
                mode,
                success: false,
                failure_reason: "request_failed",
            });
            // Surface via console for now; a toast is added in the Phase 6 polish.
            console.warn("Publish/schedule error:", e);
        } finally {
            setPublishing(false);
        }
    }, [contentId, publishing, locked, destinations, platformOptions, scheduleMode, date, timeOfPosting, updateContent, saveVariations, selectedBrand?.id, title, idea, caption, hashtags, script, imagePrompt, attachments, markAhaMoment]);

    // The content fields the publish-readiness rules look at. Shared by the
    // pre-open gate here and the per-destination checks inside the modal.
    // A design that hasn't been rendered (or was edited since) is not
    // publishable, even when stale attachments make it look like it is.
    const designRenderState = useMemo(() => {
        // Only a film can be unrendered. An upload IS its own media, and the
        // media rules below catch an empty post.
        const film = seedItem?.designV3Ref;
        if (!film?.designId) return undefined;
        // No export yet. "never" rather than falling through to the media
        // rules, so the user is told to render rather than sent looking for
        // an upload button they do not need.
        if (!film.renderUrl) return "never" as const;
        // Exported, then edited. `updatedAt` is stamped by the mirror on every
        // revision the studio commits and `renderedAt` by the render worker,
        // so this is literally "the film changed after we exported it" — the
        // case worth gating, because the attachments DO exist and every media
        // rule below would pass on a video of the previous cut.
        if (film.renderedAt && film.updatedAt && film.updatedAt > film.renderedAt) {
            return "stale" as const;
        }
        return "current" as const;
    }, [seedItem?.designV3Ref]);

    // ── And the same question about each CUT ─────────────────────────────
    // `designRenderState` above is the MASTER's, derived from the pointer on
    // this content. It says nothing about a per-platform cut, and a
    // destination publishing its own cut's film is judged on that cut — so
    // without this, three rendered cuts and one edit to the film published
    // three stale films in silence, while a fourth destination still on the
    // master was blocked for exactly the same staleness.
    //
    // Read from the cuts endpoint rather than derived here, because staleness
    // is "rendered from a revision the design has moved off" and only the
    // backend holds both halves of that comparison. The same row the studio's
    // chips draw, so the two cannot disagree. Re-read when the film changes.
    const { cuts: designCuts } = useDesignCuts(
        selectedBrand?.id,
        seedItem?.designV3Ref?.designId,
        String(seedItem?.designV3Ref?.updatedAt ?? "")
    );
    const cutStates = useMemo(() => cutStatesByPlatform(designCuts), [designCuts]);

    const publishReadiness: PublishReadinessInput = useMemo(
        () => ({
            contentFormat: contentType,
            attachments,
            caption,
            title,
            hashtags,
            designRenderState,
            // ⚠️ Readiness is no longer one answer. A per-platform cut's film
            // lands on that platform's variation, so Instagram can be ready
            // while YouTube waits — and the gate has to read the same merge
            // the publisher runs rather than only the generic post. Without
            // this the modal refuses a publish the backend would make.
            variations,
            // Which platforms this post still goes to. A variation outlives the
            // target it was made for, and an orphaned one used to stand the
            // content-tier gates down for a post it has nothing to do with.
            targetPlatforms,
            cutStates,
        }),
        [
            contentType,
            attachments,
            caption,
            title,
            hashtags,
            designRenderState,
            variations,
            targetPlatforms,
            cutStates,
        ]
    );

    // Guard the publish entry point. Three gates, in order of how early they can
    // be answered:
    //   1. No connected accounts at all → route to Connected Accounts.
    //   2. Required content fields still empty → DON'T open the modal; scroll to
    //      the field and flash it. These are the same rules the backend enforces
    //      at publish time, run early so the user isn't told minutes later by a
    //      `partially_failed` status.
    //   3. Plan posting cap → a non-blocking nudge.
    const handleOpenPublish = useCallback(() => {
        if (publishableAccounts.length === 0) {
            setShowNoSocialsModal(true);
            return;
        }
        if (!checkBeforePublish(publishReadiness)) return;

        // Nothing has been picked yet — the user already declared which
        // platforms this content targets, and publishableAccounts is filtered to
        // exactly those, so make the obvious choice for them instead of opening
        // on an empty selection with a "select at least one account" scold.
        if (destinations.length === 0) {
            setDestinations(
                publishableAccounts.map((a) => ({
                    socialAccountId: a.id,
                    platform: a.platform as SocialDestination["platform"],
                    username: socialAccountLabel(a),
                }))
            );
        }

        // High-intent: the content is finished and they're one tap from
        // shipping. Nudge when the plan caps posting (free plans only; -1 is
        // unlimited). Non-blocking — the publish sheet still opens.
        if (maxPostsPerMonth >= 0) {
            maybeNudge("publish_over_cap");
        }
        setShowPublishModal(true);
    }, [
        publishableAccounts,
        maxPostsPerMonth,
        maybeNudge,
        checkBeforePublish,
        publishReadiness,
        destinations.length,
    ]);

    // Unschedule a scheduled post: cancels the backend Step Functions execution
    // and reverts status to "approved", which unlocks the editor again. Returns
    // true on success so callers (e.g. delete) can sequence off it.
    const handleUnschedule = useCallback(async (): Promise<boolean> => {
        if (!contentId || unscheduling) return false;
        const brandId = selectedBrand?.id;
        if (!brandId) return false;
        setUnscheduling(true);
        try {
            const res = await HttpWrapper.fetch(
                `/api/v2/brands/${brandId}/contents/${contentId}/schedule`,
                { method: "DELETE" }
            );
            if (!res.ok) throw new Error(`Unschedule failed (${res.status})`);
            setStatus("approved");
            skipDirtyRef.current = true;
            setDirty(false);
            return true;
        } catch (e) {
            console.warn("Unschedule error:", e);
            return false;
        } finally {
            setUnscheduling(false);
        }
    }, [contentId, unscheduling, selectedBrand?.id]);

    // Retry only the socials that failed on the last publish run. Fire-and-forget:
    // the backend re-queues those destinations and the panel updates live from the
    // Firestore listener (status flips back to "publishing" for those rows).
    const [retrying, setRetrying] = useState(false);
    const handleRetryPublish = useCallback(async () => {
        if (!contentId || retrying) return;
        const brandId = selectedBrand?.id;
        if (!brandId) return;
        setRetrying(true);
        // Every retry is a publish that already failed once, so the rate of
        // this event against content_published is the real reliability number.
        track("content_publish_retried", {});
        try {
            const res = await HttpWrapper.fetch(
                `/api/v2/brands/${brandId}/contents/${contentId}/publish/retry`,
                { method: "POST" }
            );
            if (!res.ok) throw new Error(`Retry failed (${res.status})`);
        } catch (e) {
            Toaster.error("Couldn't retry", "Please try again.");
            console.warn("Retry publish error:", e);
        } finally {
            setRetrying(false);
        }
    }, [contentId, retrying, selectedBrand?.id]);

    const handleReconnectAccounts = useCallback(() => {
        // A distinct door from publish_blocked: this one is a BROKEN token on
        // an account that is already connected, not a missing account, and the
        // two need different fixes.
        goToConnectedAccounts("publish_reconnect");
    }, []);

    const handleCreateCollab = useCallback(() => {
        router.push("/hire-us");
    }, [router]);

    // Shared success path: drop the doc-gone page back to the contents list,
    // skipping the unsaved-changes guard (the doc no longer exists).
    const [deleteAsk, setDeleteAsk] = useState(false);

    const leaveAfterDelete = useCallback(() => {
        Toaster.success("Content deleted", `"${title || "Content"}" was removed.`);
        if (router.canGoBack()) {
            router.back();
        } else {
            router.replace("/contents");
        }
    }, [title, router]);

    // Permanently delete this content (frontend Firestore delete, gated by the
    // `delete_content` capability + a confirmation modal). Locked states are
    // guarded:
    //   • posted   → blocked. The live social post isn't ours to remove, and the
    //                record is kept for analytics history.
    //   • scheduled → must unschedule first (cancels the backend Step Functions
    //                 job), otherwise the delete would orphan it. We chain
    //                 unschedule → delete behind a single confirm.
    const handleDelete = useCallback(() => {
        if (!contentId) return;

        if (status === "posted") {
            openModal({
                title: "Can't delete a posted item",
                description:
                    "This content has already been published to your connected socials. Deleting it here wouldn't remove the live post — and the record is kept so its performance stays in your analytics.",
                confirmText: "Got it",
                cancelText: "",
                confirmAction: () => { },
            });
            return;
        }

        // Everything else goes through the modal that can ask the second
        // question — whether the design on this post goes with it. Scheduled
        // is in here too rather than in a confirm of its own: the schedule is
        // something to cancel on the way, not a different decision.
        setDeleteAsk(true);
    }, [contentId, status, openModal]);

    /**
     * Carry out the delete the modal asked about.
     *
     * `choice` goes straight to the backend, which is the only place that can
     * act on it — firestore.rules denies client writes to `designs`, so the
     * unlink this needs was never possible from here.
     */
    const runDelete = useCallback(
        async (choice: LinkedDesignChoice) => {
            if (!contentId) return;
            if (status === "scheduled") {
                const unscheduled = await handleUnschedule();
                if (!unscheduled) {
                    Toaster.error("Couldn't unschedule", "Please try again.");
                    return;
                }
            }
            const ok = await deleteContent(contentId, choice);
            if (!ok) {
                Toaster.error("Couldn't delete", "Please try again.");
                return;
            }
            setDeleteAsk(false);
            leaveAfterDelete();
        },
        [contentId, status, handleUnschedule, deleteContent, leaveAfterDelete],
    );

    // Duplicate this content into a fresh draft copy. Captures the current
    // (possibly unsaved) editor state so the copy mirrors what's on screen, and
    // deliberately drops publishing state (destinations / schedule / status) so
    // the duplicate starts as an editable draft. Navigates to the new copy.
    const [duplicating, setDuplicating] = useState(false);
    const handleDuplicate = useCallback(async () => {
        if (!contentId || duplicating) return;
        setDuplicating(true);
        try {
            // ISO "YYYY-MM-DD" from the local-midnight date the picker produces.
            const isoDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
            const newId = await addContent(
                {
                    title: title ? `${title} (Copy)` : "Untitled content (Copy)",
                    idea,
                    date: isoDate,
                    type: contentType,
                },
                {
                    platforms: targetPlatforms,
                    caption,
                    hashtags,
                    timeOfPosting,
                    script,
                    imagePrompt,
                    attachments,
                }
            );
            if (!newId) {
                Toaster.error("Couldn't duplicate", "Please try again.");
                return;
            }
            Toaster.success("Content duplicated", "Opened the new copy.");
            router.push({
                pathname: "/(main)/(drawer)/(tabs)/(content)/contents/[contentId]" as any,
                params: { contentId: newId },
            });
        } catch (e) {
            console.warn("Duplicate content error:", e);
            Toaster.error("Couldn't duplicate", "Please try again.");
        } finally {
            setDuplicating(false);
        }
    }, [contentId, duplicating, addContent, date, title, idea, contentType, targetPlatforms, caption, hashtags, timeOfPosting, script, imagePrompt, attachments, router]);

    // ── Back navigation with an unsaved-changes guard ────────────────────────
    const doNavigateBack = useCallback(() => {
        if (router.canGoBack()) {
            router.back();
        } else {
            router.replace("/contents");
        }
    }, [router]);

    // Header back press: prompt to save/discard when there are unsaved edits,
    // otherwise leave straight away.
    const handleBackPress = useCallback(() => {
        if (anyDirty) {
            setShowLeaveConfirm(true);
        } else {
            doNavigateBack();
        }
    }, [anyDirty, doNavigateBack]);

    const handleLeaveSave = useCallback(async () => {
        const ok = await handleSave();
        if (!ok) return; // save failed — keep the prompt open so the user can retry or discard
        setShowLeaveConfirm(false);
        doNavigateBack();
    }, [handleSave, doNavigateBack]);

    const handleLeaveDiscard = useCallback(() => {
        setShowLeaveConfirm(false);
        doNavigateBack();
    }, [doNavigateBack]);

    // Snapshots of the last AI result, captured the moment a new request fires.
    // The apply-effects use these to tell a fresh result apart from a stale one
    // left over from a previous run (e.g. when a request fails and the hook
    // never replaces its result array).
    const captionSnapRef = useRef<CaptionVariant[] | null>(null);
    const hashtagSnapRef = useRef<HashtagGroup[] | null>(null);

    // Summarise every per-platform variation for the AI: the values that will
    // actually publish to each platform (generic resolved through any override),
    // plus which fields were explicitly overridden. Shared by the chat panel and
    // the caption/hashtag enhance requests so the AI always sees the full set.
    const buildAIVariations = useCallback((): LiveContentVariation[] => {
        const generic = { caption, hashtags, attachments, platformOptions };
        return variations.map((v) => {
            const eff = effectiveContentForPlatform(generic, v);
            return {
                platform: SOCIAL_PLATFORM_MAP[v.platform]?.label ?? v.platform,
                caption: eff.caption,
                hashtags: eff.hashtags,
                overriddenFields: v.overriddenFields ?? [],
                platformOptions: v.platformOptions,
            };
        });
    }, [variations, caption, hashtags, attachments, platformOptions]);

    const handleMagicGenerate = useCallback(
        (prompt: string, model?: string) => {
            const target = magicTarget;
            if (!target) return;
            // Pre-flight: about to spend tokens on work already in progress —
            // the strongest moment to surface the upgrade nudge. Only nudges
            // when the wallet is already low/critical, and never blocks.
            if (tokens.state === "low" || tokens.state === "critical") {
                maybeNudge("generate_low_tokens");
            }
            // The editor the modal was opened from: "generic" or a platform tab.
            const forPlatform = magicPlatform;
            const isVariation = forPlatform !== "generic";
            const variation = isVariation ? variationByPlatform[forPlatform] : undefined;

            // Prompt-context platform: the variation's own platform, else the
            // content's primary targeted platform.
            const primaryPlatform = targetPlatforms[0];
            const platform = isVariation
                ? SOCIAL_PLATFORM_MAP[forPlatform]?.label ?? forPlatform
                : primaryPlatform
                    ? SOCIAL_PLATFORM_MAP[primaryPlatform]?.label ?? "Instagram"
                    : "Instagram";

            // Resolve the caption/hashtags the AI should refine: the variation's
            // effective (overridden-or-inherited) values on a variation tab, else
            // the generic values. Pass the current (possibly unsaved) editor state
            // so the AI writes with what's on screen right now, not the last save.
            const generic = { caption, hashtags, attachments, platformOptions };
            const eff = isVariation ? effectiveContentForPlatform(generic, variation) : generic;
            const liveContent = {
                title,
                description: idea,
                caption: eff.caption,
                hashtags: eff.hashtags,
                script,
            };
            const aiVariations = buildAIVariations();
            // Full variation context + the exact platform/field being generated,
            // so the AI tailors the result and stays aware of the sibling variants.
            const varCtx = {
                variations: aiVariations,
                targetPlatform: isVariation ? platform : undefined,
                targetField: target,
            };

            // Flip the per-target flag and fire the request. The modal closes
            // itself (onClose) — the user is free to keep editing while the
            // inline hint shows progress and the result lands automatically.
            if (target === "caption") {
                captionSnapRef.current = aiCaptions;
                setCaptionGenTarget(forPlatform);
                generateCaption({
                    topic: prompt,
                    platform,
                    format: contentType,
                    contextId: contentId,
                    model,
                    ...liveContent,
                    ...varCtx,
                });
            } else {
                hashtagSnapRef.current = aiHashtags;
                setHashtagGenTarget(forPlatform);
                generateHashtags({
                    topic: prompt,
                    platform,
                    format: contentType,
                    contextId: contentId,
                    model,
                    ...liveContent,
                    ...varCtx,
                });
            }
        },
        [magicTarget, magicPlatform, variationByPlatform, contentType, contentId, title, idea, caption, hashtags, script, attachments, platformOptions, aiCaptions, aiHashtags, generateCaption, generateHashtags, targetPlatforms, buildAIVariations, tokens.state, maybeNudge]
    );

    const handleScriptAiEnhance = useCallback((model?: string) => {
        setScript("");
        const keyMessage = scriptAiPrompt.trim();
        if (!keyMessage) return;
        setIsGeneratingScript(true);
        generateScript({
            videoType: isReel ? "Reel" : "Video",
            topic: title || idea || "Brand content",
            keyMessage,
            tone: "friendly",
            contextId: contentId,
            model,
            // Live editor state so the script reflects the current piece.
            title,
            format: contentType,
            description: idea,
            caption,
            hashtags,
        });
    }, [scriptAiPrompt, isReel, title, idea, contentType, caption, hashtags, contentId, generateScript]);

    // Snapshot the current (possibly unsaved) editor state for the AI chat, so
    // every chat message reasons about exactly what's on screen now — not the
    // last-saved Firestore doc. Read lazily by AIChatPanel at send time.
    const getLiveChatContent = useCallback(
        (): LiveContent => ({
            title,
            description: idea,
            format: contentType,
            platforms: targetPlatforms.map((p) => SOCIAL_PLATFORM_MAP[p]?.label ?? p),
            caption,
            hashtags,
            script,
            attachments: attachments.map((a) => ({
                type: a.type,
                imageUrl: a.imageUrl,
                playUrl: a.playUrl,
                appleUrl: a.appleUrl,
            })),
            // Every per-platform variation, so the chat AI reasons about the whole
            // piece (generic + each tailored variant), not just the generic body.
            variations: buildAIVariations(),
        }),
        [title, idea, contentType, targetPlatforms, caption, hashtags, script, attachments, buildAIVariations]
    );

    /**
     * ⚠️ DORMANT — nothing in the content detail UI calls this any more.
     *
     * It drove the old "Generate images" lane, which is gone: photoreal
     * generation is now an APPROACH on the composer, and it runs through the
     * AI chat's `generate_image` tool, which writes a design document instead
     * of loose attachments. That is what lets a generated image be captioned.
     *
     * Kept, not deleted, because the websocket path it calls is still live and
     * still used by the calendar module — and because `imagePrompt` below it is
     * persisted on the content doc and read by save, publish and duplicate.
     * Removing the whole chain is its own change, not a rider on this one.
     */
    const handleImageGenerate = useCallback((promptArg?: string, style?: string, focusedSlideIndex?: number, model?: string) => {
        const p = (promptArg ?? imagePrompt).trim();
        if (!p) return;
        if (tokens.state === "low" || tokens.state === "critical") {
            maybeNudge("generate_low_tokens");
        }
        setImagePrompt(p);
        setIsGeneratingImage(true);
        generateImage({
            description: p,
            style,
            // The content type dictates the ratio — the user is never offered a
            // choice that would fail this type's own upload validation.
            aspectRatio: MEDIA_SPEC[contentType].aspectRatios[0] ?? "1:1",
            count: 1,
            contextId: contentId,
            multi: MEDIA_SPEC[contentType].multi,
            // Carousel: which slide to act on. Backend decides edit-vs-add.
            focusedSlideIndex,
            model,
        });
    }, [imagePrompt, contentType, contentId, generateImage, tokens.state, maybeNudge]);

    // Clear the media back to the lane chooser.
    //
    // Both the design pointer AND the attachments have to go: a rendered design's
    // attachments ARE the design, so dropping only `designRef` would leave an
    // orphaned render that looks like an upload and can no longer be edited.
    // The `designs` subcollection is deliberately left intact — the revisions stay
    // recoverable from the Studio's "Restore previous design".
    const handleClearMedia = useCallback(async () => {
        if (!contentId || locked) return;
        // Persisted below in the same breath, so this must not raise the dirty
        // flag — otherwise leaving the page prompts about a change already saved.
        skipDirtyRef.current = true;
        setAttachments([]);
        try {
            await updateContent(contentId, {
                attachments: [],
                designRef: deleteField() as any,
                // The timeline goes with it. A composition WINS over a design
                // when the backend resolves what to render, so leaving the
                // pointer behind would keep rendering a timeline whose design
                // clip no longer exists. The revisions themselves stay, like
                // the designs do.
                compositionRef: deleteField() as any,
                // And the v3 pointer. Leaving it behind made Clear look like
                // it had done nothing: resolveMediaLane reads designV3Ref
                // FIRST, so the film came straight back. Unlinking only —
                // the design document itself survives and stays in Design
                // Studio, the same way a deleted content unlinks rather than
                // cascading (see UnlinkBrandDesignsFromContent).
                designV3Ref: deleteField() as any,
                source: deleteField() as any,
            });
        } catch (e) {
            console.warn("Clear media error:", e);
        }
    }, [contentId, locked, updateContent]);

    // React to AI generation results streaming back from the backend.

    // Captions: when the request settles (loading true → false), take the first
    // variant and apply it, then release the field. The snapshot guard skips a
    // stale array (e.g. a failed call left the previous result untouched) so we
    // never overwrite the caption with old data — but we always clear the flag.
    const prevCaptionLoadingRef = useRef(false);
    useEffect(() => {
        const settled = prevCaptionLoadingRef.current && !captionLoading;
        prevCaptionLoadingRef.current = captionLoading;
        if (!settled || captionGenTarget === null) return;
        if (aiCaptions.length > 0 && aiCaptions !== captionSnapRef.current) {
            const text = aiCaptions[0].text;
            // Route to the editor that requested it: generic field, or the
            // variation's caption override (which also flags it overridden).
            if (captionGenTarget === "generic") setCaption(text);
            else setOverride(captionGenTarget, "caption", text);
        }
        setCaptionGenTarget(null);
    }, [captionLoading, captionGenTarget, aiCaptions, setOverride]);

    // Hashtags: flatten all tier groups into a single space-separated #tag string.
    const prevHashtagLoadingRef = useRef(false);
    useEffect(() => {
        const settled = prevHashtagLoadingRef.current && !hashtagLoading;
        prevHashtagLoadingRef.current = hashtagLoading;
        if (!settled || hashtagGenTarget === null) return;
        if (aiHashtags.length > 0 && aiHashtags !== hashtagSnapRef.current) {
            const joined = aiHashtags
                .flatMap((g) => g.tags)
                .map((t) => `#${t}`)
                .join(" ");
            if (hashtagGenTarget === "generic") setHashtags(joined);
            else setOverride(hashtagGenTarget, "hashtags", joined);
        }
        setHashtagGenTarget(null);
    }, [hashtagLoading, hashtagGenTarget, aiHashtags, setOverride]);

    // Script: stream into the script field. Append on first run; replace the
    // streamed block on subsequent token updates so the user sees it grow live.
    const scriptStreamStartRef = useRef<number | null>(null);
    useEffect(() => {
        if (!isGeneratingScript) return;
        if (!aiScript) return;
        if (scriptStreamStartRef.current === null) {
            // Mark insertion point right before the streamed content lands.
            scriptStreamStartRef.current = (script ? script.length + 2 : 0);
        }
        const start = scriptStreamStartRef.current;
        setScript((prev) => {
            const base = prev.slice(0, start);
            return (base ? base + (base.endsWith("\n\n") ? "" : "\n\n") : "") + aiScript;
        });
        if (!scriptStreaming) {
            setScriptAiPrompt("");
            setIsGeneratingScript(false);
            scriptStreamStartRef.current = null;
        }
    }, [aiScript, scriptStreaming, isGeneratingScript]);

    // Image (websocket fast-path): once the stream settles, just release the local
    // generating flag for snappy feedback. The displayed gallery is reconciled
    // from the content doc below (the backend persists results there), so we do
    // NOT mutate attachments here — append/replace-last would be wrong for an
    // in-place slide edit. Firestore (onSnapshot) is the source of truth.
    useEffect(() => {
        if (!isGeneratingImage) return;
        if (imagesStreaming) return;
        if (aiImages.length === 0) return;
        setIsGeneratingImage(false);
    }, [aiImages, imagesStreaming, isGeneratingImage]);

    // Image (backend-driven reconciliation): the job's status + result live on the
    // content doc, so a generation survives a websocket drop or a page reload.
    // On each generation tick (and on done/error) adopt the server's attachments
    // WHOLESALE — index-correct for generate, enhance-edit-at-index, and
    // enhance-add alike. Keyed off the job signature so it fires only while a job
    // progresses, never reverting the user's own later manual edits.
    const lastGenSyncRef = useRef<string>("");
    useEffect(() => {
        const gen = seedItem?.imageGeneration;
        if (!gen) return;
        const sig = `${gen.startedAt ?? 0}-${gen.status}-${gen.completedCount ?? 0}`;
        if (lastGenSyncRef.current === sig) return;
        lastGenSyncRef.current = sig;

        if (gen.status === "done" || gen.status === "error") {
            setIsGeneratingImage(false);
        }
        const serverAtt = seedItem?.attachments ?? [];
        setAttachments((local) => {
            if (sameAttachments(local, serverAtt)) return local;
            // Backend already persisted these — don't flag the form as dirty.
            skipDirtyRef.current = true;
            return serverAtt;
        });
    }, [seedItem?.imageGeneration, seedItem?.attachments]);

    // Device locale, not a hardcoded "en-IN" — the app is not India-only.
    const formattedDate = date.toLocaleDateString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
    });

    const statusColorSet = contentStatusColors(status, colors);

    const headerActions = useMemo(
        () => [
            // Comments / AI Chat / Preview moved to the mobile RightPanelFab
            // (bottom-right); desktop keeps them in the RightSidePanel rail.

            // ⋮ Overflow menu — Content details, Share, and Delete. Grouping the
            // secondary + destructive actions here keeps the header lean (esp.
            // on !xl, where Publish + Save already fill the row).
            <ContentActionsMenu
                key="menu"
                onDetails={() => setActiveTab("overview")}
                onShare={
                    selectedBrand?.id && contentId && hasCapability("manage_content")
                        ? () => setShowShareModal(true)
                        : undefined
                }
                onDuplicate={hasCapability("manage_content") ? handleDuplicate : undefined}
                onDelete={hasCapability("delete_content") ? handleDelete : undefined}
                onOpenStudio={
                    // Only for the types that HAVE media. A text post or a
                    // live has nothing to author, and offering a canvas for it
                    // is an invitation to a dead end.
                    contentId && mediaSpec.kind !== "none" && hasCapability("manage_content")
                        ? () =>
                              // The object form is the typed API, but
                              // expo-router's route union is GENERATED by the
                              // dev server and does not know about a new file
                              // until the next run — hence the cast, which
                              // falls away after the first `expo start` once
                              // this lands.
                              openStudio()
                        : undefined
                }
            />,
            // 🚀 Publish / schedule — hidden once locked (scheduled / posted)
            locked ? null : (
                <Pressable
                    key="publish"
                    style={({ pressed }) => [
                        xl ? styles.publishHeaderBtn : styles.iconBtn,
                        pressed && styles.iconBtnPressed,
                    ]}
                    onPress={handleOpenPublish}
                    accessibilityRole="button"
                    accessibilityLabel="Publish or schedule"
                >
                    <FontAwesomeIcon icon={faPaperPlane} size={13} color={colors.primary} />
                    {xl && <Text style={styles.publishHeaderText}>Publish or schedule</Text>}
                </Pressable>
            ),
            // Save — hidden once locked (scheduled / posted)
            locked ? null : (
                <Pressable
                    key="save"
                    style={({ pressed }) => [
                        xl ? styles.saveBtn : styles.saveBtnIcon,
                        !anyDirty && styles.saveBtnSaved,
                        pressed && styles.btnPressed,
                    ]}
                    onPress={handleSave}
                    disabled={saveState === "saving" || !anyDirty}
                    accessibilityRole="button"
                    accessibilityLabel={anyDirty ? "Save (unsaved changes)" : "Saved"}
                >
                    {saveState === "saving" ? (
                        xl ? <Text style={styles.saveBtnText}>Saving…</Text> : <ActivityIndicator size="small" color={colors.onPrimary} />
                    ) : (
                        <>
                            <FontAwesomeIcon icon={faCheck} size={13} color={colors.onPrimary} />
                            {xl && <Text style={styles.saveBtnText}>{anyDirty ? "Save" : "Saved"}</Text>}
                        </>
                    )}
                </Pressable>
            ),
        ],
        // `openStudio` and `mediaSpec` belong here. Omitting openStudio was
        // harmless while it closed over nothing but a route param; it now
        // closes over `contentType`, which falls back to "post" until
        // seedItem hydrates — so a memo built on the first render could open
        // the studio for a REEL and create the design at 1080x1080.
        [styles, colors, handleSave, saveState, xl, anyDirty, locked, selectedBrand?.id, contentId, hasCapability, handleOpenPublish, handleDuplicate, handleDelete, openStudio, mediaSpec.kind]
    );

    // When the Design Stage takes over the centre column it goes truly
    // full-bleed — the page header hides so the canvas owns the whole screen.


    // Entering the Studio with an empty canvas, the centre IS the composer — so
    // the chat panel starts collapsed. Two prompt boxes side by side, each
    // asking the same question, made the user choose which one was real. It
    // opens by itself the moment a brief is sent (handleSubmitBrief), which is
    // when the conversation becomes the thing worth watching.

    return (
        <AppLayout>
            <PageHeader
                title={title || "Create Content"}
                showBackButton
                onBackPress={handleBackPress}
                actionButtons={headerActions}
                mobileActions="all"
                customMainContent={
                    <View style={styles.headerMain}>
                        <View style={styles.headerTitleRow}>
                            <Text style={styles.headerTitleText} numberOfLines={1}>
                                {title || "Create Content"}
                            </Text>
                            <Pressable
                                style={({ pressed }) => [
                                    styles.statusBadge,
                                    { backgroundColor: statusColorSet.bg },
                                    pressed && styles.pressed,
                                ]}
                                onPress={() => setActiveTab("overview")}
                                accessibilityRole="button"
                                accessibilityLabel={`Status: ${CONTENT_STATUS_LABELS[status]}. Open the Overview tab`}
                            >
                                <Text style={[styles.statusBadgeText, { color: statusColorSet.fg }]}>
                                    {CONTENT_STATUS_LABELS[status]}
                                </Text>
                            </Pressable>
                        </View>
                        {xl ? (
                            <View style={styles.headerMetaRow}>
                                <Text style={styles.headerTypeText}>
                                    {CONTENT_TYPE_LABELS[contentType]}
                                </Text>
                                {targetPlatforms.length > 0 ? (
                                    <>
                                        <Text style={styles.headerMetaDot}>·</Text>
                                        <View style={styles.headerPlatformRow}>
                                            {targetPlatforms.map((p) => (
                                                <View key={p} style={styles.headerPlatformChip}>
                                                    <View
                                                        style={[
                                                            styles.headerPlatformDot,
                                                            {
                                                                backgroundColor:
                                                                    colors[SOCIAL_PLATFORM_MAP[p]?.colorKey] ??
                                                                    colors.textSecondary,
                                                            },
                                                        ]}
                                                    />
                                                    <Text style={styles.headerPlatformText}>
                                                        {SOCIAL_PLATFORM_MAP[p]?.label ?? p}
                                                    </Text>
                                                </View>
                                            ))}
                                        </View>
                                    </>
                                ) : null}
                            </View>
                        ) : null}
                    </View>
                }
            />

            {/* ── Split layout: form (left) + comments panel (right) ─────── */}
            <View
                style={styles.splitContainer}
                onLayout={(e) => setSplitWidth(e.nativeEvent.layout.width)}
            >
                {/* Left: scrollable form */}
                <KeyboardAvoidingView
                    style={styles.flex1}
                    behavior={Platform.OS === "ios" ? "padding" : undefined}
                >
                    <ScrollView
                        ref={scrollRef}
                        contentContainerStyle={styles.scroll}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        {/* ── Tabs: Overview │ Content · platforms · ＋ ───────────
                            Always shown now. The bar used to be hidden for
                            single-platform content, which had no variations to
                            switch between — but Overview is not a variation, and
                            hiding the bar would make the brief and the handoff
                            unreachable for exactly the simplest posts. */}
                        <View style={styles.section}>
                            {/* No explanatory line under the strip. It described
                                the mechanism ("add a tab… the shared default")
                                rather than anything the reader wanted, and sat
                                between the tabs and the content they switch —
                                the one place nothing should interrupt. The "+"
                                tab already says what it does. */}
                            <VariationTabs
                                active={activeTab}
                                variationPlatforms={variationPlatforms}
                                onSelect={setActiveTab}
                                onAddPress={() => setShowVariationModal(true)}
                                canAdd={!locked && !soloPlatform && availableForVariation.length > 0}
                            />
                        </View>

                        {/* ── Lock banner: scheduled / posted content is read-only ── */}
                        {locked ? (
                            <View style={styles.section}>
                                <View style={styles.lockBanner}>
                                    <View style={styles.lockIconWrap}>
                                        <FontAwesomeIcon icon={faLock} size={14} color={colors.primary} />
                                    </View>
                                    <View style={styles.lockBannerBody}>
                                        <Text style={styles.lockBannerTitle}>
                                            {status === "publishing"
                                                ? "Publishing…"
                                                : status === "partially_failed"
                                                    ? "Partially published"
                                                    : status === "posted"
                                                        ? "Published — locked"
                                                        : "Scheduled — locked"}
                                        </Text>
                                        <Text style={styles.lockBannerSub}>
                                            {status === "publishing"
                                                ? "Publishing to your connected socials — watch the progress above."
                                                : status === "partially_failed"
                                                    ? "This went live on some socials. Review the failures and retry above."
                                                    : status === "posted"
                                                        ? "This content has been published and can no longer be edited."
                                                        : "Editing is paused while this post is scheduled. Unschedule it to make changes."}
                                        </Text>
                                    </View>
                                    {status === "scheduled" ? (
                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.unscheduleBtn,
                                                pressed && styles.btnPressed,
                                            ]}
                                            onPress={handleUnschedule}
                                            disabled={unscheduling}
                                            accessibilityRole="button"
                                            accessibilityLabel="Unschedule post"
                                        >
                                            {unscheduling ? (
                                                <ActivityIndicator size="small" color={colors.primary} />
                                            ) : (
                                                <FontAwesomeIcon icon={faCalendarXmark} size={13} color={colors.primary} />
                                            )}
                                            <Text style={styles.unscheduleBtnText}>
                                                {unscheduling ? "Unscheduling…" : "Unschedule"}
                                            </Text>
                                        </Pressable>
                                    ) : null}
                                </View>
                            </View>
                        ) : null}

                        {/* Publish status sits OUTSIDE the tabs: it is a live banner
                            about the whole content, and a publish in progress must not
                            be hidden behind a tab nobody has open. */}
                        {/* ── Per-social publish status (live while publishing + after) ── */}
                        {seedItem?.publishResults && seedItem.publishResults.length > 0 ? (
                            <View style={styles.section}>
                                <PublishStatusPanel
                                    results={seedItem.publishResults}
                                    socialAccounts={socialAccounts}
                                    overallStatus={status}
                                    onRetry={handleRetryPublish}
                                    retrying={retrying}
                                    onReconnect={handleReconnectAccounts}
                                />
                            </View>
                        ) : null}

                        {/* ── Overview, a platform variation, or the post itself ── */}
                        {activeTab === "overview" ? (
                          <>
                        {/* ── OVERVIEW: the brief, the plan, the handoff ──────────
                            Everything ABOUT the post rather than the post itself.
                            It used to sit above and between the fields people
                            actually edit, so the caption began three scrolls down,
                            past material nobody re-reads once the work starts. */}
                        {/* The brief, edited in place. This was a read-only title,
                            a type chip and a truncated idea — with the real fields
                            behind a dialog you had to know to open. The reference
                            material and the form that edits it are the same thing,
                            so they are now one card at the top of the tab that
                            exists for them. */}
                        <View style={styles.section}>
                            <SectionLabel>BRIEF</SectionLabel>
                            <ContentBriefFields
                                title={title}
                                idea={idea}
                                status={status}
                                contentType={contentType}
                                platforms={targetPlatforms}
                                onChangeTitle={setTitle}
                                onChangeIdea={setIdea}
                                onChangeStatus={handleStatusChange}
                                onChangePlatforms={handlePlatformsChange}
                                readOnly={locked}
                                contentPillars={seedItem?.contentPillars}
                                strategyId={seedItem?.strategyId}
                                strategyName={
                                    seedItem?.strategyId
                                        ? strategies.find((st) => st.id === seedItem.strategyId)?.title
                                        : undefined
                                }
                                onOpenStrategy={(strategyId) =>
                                    router.push({
                                        pathname:
                                            "/(main)/(drawer)/(tabs)/(content)/content-strategies/[strategyId]" as any,
                                        params: { strategyId },
                                    })
                                }
                            />
                        </View>

                        {/* ── Posting summary (only once configured) ──────────── */}
                        {destinations.length > 0 ? (
                            <View style={styles.section}>
                                <PostingSummary
                                    socialAccounts={publishableAccounts}
                                    destinations={destinations}
                                    scheduleMode={scheduleMode}
                                    formattedDate={formattedDate}
                                    timeOfPosting={timeOfPosting}
                                    onEdit={() => setShowPublishModal(true)}
                                    locked={status === "posted" || status === "partially_failed" || status === "publishing"}
                                    postedAt={
                                        status === "posted" || status === "partially_failed"
                                            ? seedItem?.scheduledAt
                                            : undefined
                                    }
                                />
                            </View>
                        ) : null}

                        {/* ── Post performance (live analytics + comments) ────── */}
                        {(status === "posted" || status === "partially_failed") && seedItem ? (
                            <View style={styles.section}>
                                <PostPerformance content={seedItem} />
                            </View>
                        ) : null}

                        {/* The script was inline only for `live`; everything else
                            had to open a modal from the handoff card. Here it has
                            room, so it is inline for anything scripted — the modal
                            stays for the wide, focused pass. */}
                        {mediaSpec.hasScript ? (
                            <View style={styles.section}>
                                <ScriptEditor
                                    title="Script & timeline"
                                    subtitle={
                                        isFilmed
                                            ? "Shot by shot. Ask the AI to draft it, then edit freely."
                                            : "Outline the talking points and flow for your live session."
                                    }
                                    script={script}
                                    onScriptChange={setScript}
                                    aiPrompt={scriptAiPrompt}
                                    onAiPromptChange={setScriptAiPrompt}
                                    onEnhance={handleScriptAiEnhance}
                                    isGenerating={isGeneratingScript}
                                    task="script"
                                    contentId={contentId}
                                    onSendToChat={handleSendToChat}
                                    readOnly={locked}
                                    aiScriptPending={aiScriptUpdate !== null}
                                    onAcceptAiScript={acceptAiScript}
                                    onDismissAiScript={() => setAiScriptUpdate(null)}
                                />
                            </View>
                        ) : null}

                        {/* Directly under the script, because it is a read ON the
                            script and nothing else — above the handoff, which is
                            what you do once you believe the script is right. */}
                        {mediaSpec.hasScript ? (
                            <View style={styles.section}>
                                <ViralityPanel
                                    contentId={contentId}
                                    script={script}
                                    format={contentType}
                                    platforms={targetPlatforms}
                                    stored={seedItem?.viralityScore}
                                    onAskAI={handleScriptFix}
                                    readOnly={locked}
                                />
                            </View>
                        ) : null}

                        {/* After the panel, not before it: the score is what tells
                            you the hook is the weak part, and the tool for fixing
                            it should be the next thing you reach. */}
                        {mediaSpec.hasScript ? (
                            <View style={styles.section}>
                                <HookLadderCard
                                    contentId={contentId}
                                    script={script}
                                    title={title}
                                    topic={idea}
                                    format={contentType}
                                    platforms={targetPlatforms}
                                    onAskAI={handleScriptFix}
                                    readOnly={locked}
                                />
                            </View>
                        ) : null}
                        {/* ── Production & handoff (reel / video) ───────────────── */}
                        {isFilmed && (
                            <View style={styles.section}>
                                <SectionLabel>PRODUCTION &amp; HANDOFF</SectionLabel>
                                <HandoffCard
                                    isReel={isReel}
                                    onShare={
                                        selectedBrand?.id && contentId && hasCapability("manage_content")
                                            ? () => setShowShareModal(true)
                                            : undefined
                                    }
                                    onCreateCollab={
                                        hasCapability("manage_content") ? handleCreateCollab : undefined
                                    }
                                />
                            </View>
                        )}
                          </>
                        ) : activeTab !== "generic" ? (
                            <View style={styles.section}>
                                <VariationEditor
                                    platform={activeTab}
                                    variation={variationByPlatform[activeTab]}
                                    genericCaption={caption}
                                    genericHashtags={hashtags}
                                    onSetOverride={handleSetOverride}
                                    onResetField={handleResetField}
                                    onSetPlatformOptions={handleSetVariationOptions}
                                    onDelete={handleDeleteActiveVariation}
                                    onGenerateCaption={() => { setMagicPlatform(activeTab); setMagicTarget("caption"); }}
                                    onGenerateHashtags={() => { setMagicPlatform(activeTab); setMagicTarget("hashtags"); }}
                                    captionGenerating={captionGenTarget === activeTab}
                                    hashtagGenerating={hashtagGenTarget === activeTab}
                                    disabled={locked}
                                />
                            </View>
                        ) : (
                          <>
                        {/* ── CONTENT: the post itself, and nothing else ───────── */}
                        <View
                            style={[
                                styles.section,
                                highlighted === "media" && styles.sectionHighlighted,
                            ]}
                            onLayout={onSectionLayout("media")}
                        >
                            {mediaSpec.kind !== "none" && (
                                <MediaStage
                                    contentType={contentType}
                                    contentId={contentId}
                                    attachments={attachments}
                                    onAttachmentsChange={setAttachments}
                                    source={seedItem?.source}
                                    designV3Ref={seedItem?.designV3Ref}
                                    onOpenDesign={openStudio}
                                    openingDesign={openingDesign}
                                    onClearMedia={handleClearMedia}
                                    readOnly={locked}
                                    /* What each destination actually gets. A
                                       design can hold one cut per platform and
                                       each cut's films land on that platform's
                                       variation, so the stage above draws one
                                       film while others exist — these are what
                                       let the row underneath say so. */
                                    platforms={targetPlatforms}
                                    variations={variations}
                                    caption={caption}
                                    hashtags={hashtags}
                                />
                            )}

                        </View>

                        {/* ── Caption / Content ────────────────────────────────── */}
                        <View
                            style={[
                                styles.section,
                                highlighted === "caption" && styles.sectionHighlighted,
                            ]}
                            onLayout={onSectionLayout("caption")}
                        >
                            <SectionLabel>
                                {contentType === "text" ? "CONTENT" : "CAPTION"}
                            </SectionLabel>
                            <View style={styles.card}>
                                <View style={styles.inputWithWand}>
                                    <TextInput
                                        style={[
                                            styles.input,
                                            styles.inputFlex,
                                            contentType === "text"
                                                ? styles.textAreaTall
                                                : styles.textAreaShort,
                                        ]}
                                        placeholder={
                                            contentType === "text"
                                                ? "Write your post..."
                                                : "Write a compelling caption for this post..."
                                        }
                                        placeholderTextColor={colors.textSecondary}
                                        value={caption}
                                        onChangeText={setCaption}
                                        multiline
                                        maxLength={captionMaxLen}
                                        textAlignVertical="top"
                                        editable={!locked}
                                    />
                                    {!locked ? (
                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.wandBtn,
                                                pressed && styles.btnPressed,
                                            ]}
                                            onPress={() => { setMagicPlatform("generic"); setMagicTarget("caption"); }}
                                            disabled={captionGenTarget === "generic"}
                                        >
                                            {captionGenTarget === "generic" ? (
                                                <ActivityIndicator size="small" color={colors.primary} />
                                            ) : (
                                                <FontAwesomeIcon
                                                    icon={faMagicWandSparkles}
                                                    size={16}
                                                    color={colors.primary}
                                                />
                                            )}
                                        </Pressable>
                                    ) : null}
                                </View>
                            </View>
                            {/* Solo-platform: surface that platform's caption rule + a live counter. */}
                            {soloPlatform ? (
                                <View style={styles.fieldMetaRow}>
                                    <Text style={styles.fieldMetaNote} numberOfLines={2}>
                                        {soloSpec?.captionNote ?? ""}
                                    </Text>
                                    <Text
                                        style={[
                                            styles.charCounter,
                                            caption.length >= captionMaxLen && styles.charCounterMax,
                                        ]}
                                    >
                                        {caption.length}/{captionMaxLen}
                                    </Text>
                                </View>
                            ) : null}
                            {captionGenTarget === "generic" ? (
                                <View style={styles.aiHintWrap}>
                                    <AIGeneratingHint
                                        title={contentType === "text" ? "Writing your post…" : "Writing your caption…"}
                                        subtitle="You can keep working — it'll drop in here automatically when it's ready."
                                    />
                                </View>
                            ) : null}
                        </View>

                        {/* ── Hashtags ──────────────────────────────────────────── */}
                        {showHashtags ? (
                        <View style={styles.section}>
                            <SectionLabel>HASHTAGS</SectionLabel>
                            <View style={styles.card}>
                                <View style={styles.inputWithWand}>
                                    <TextInput
                                        style={[styles.input, styles.inputFlex]}
                                        placeholder="#YourBrand #Product #Niche"
                                        placeholderTextColor={colors.textSecondary}
                                        value={hashtags}
                                        onChangeText={setHashtags}
                                        maxLength={500}
                                        editable={!locked}
                                    />
                                    {!locked ? (
                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.wandBtn,
                                                pressed && styles.btnPressed,
                                            ]}
                                            onPress={() => { setMagicPlatform("generic"); setMagicTarget("hashtags"); }}
                                            disabled={hashtagGenTarget === "generic"}
                                        >
                                            {hashtagGenTarget === "generic" ? (
                                                <ActivityIndicator size="small" color={colors.primary} />
                                            ) : (
                                                <FontAwesomeIcon
                                                    icon={faMagicWandSparkles}
                                                    size={16}
                                                    color={colors.primary}
                                                />
                                            )}
                                        </Pressable>
                                    ) : null}
                                </View>
                            </View>
                            {/* Solo-platform: surface the recommended hashtag cap + live count. */}
                            {soloPlatform && soloSpec?.hashtagMax ? (
                                <View style={styles.fieldMetaRow}>
                                    <Text style={styles.fieldMetaNote} numberOfLines={1}>
                                        Recommended: up to {soloSpec.hashtagMax} hashtags
                                    </Text>
                                    <Text
                                        style={[
                                            styles.charCounter,
                                            hashtagCount > soloSpec.hashtagMax && styles.charCounterMax,
                                        ]}
                                    >
                                        {hashtagCount}/{soloSpec.hashtagMax}
                                    </Text>
                                </View>
                            ) : null}
                            {hashtagGenTarget === "generic" ? (
                                <View style={styles.aiHintWrap}>
                                    <AIGeneratingHint
                                        title="Finding the best hashtags…"
                                        subtitle="You can keep working — they'll fill in automatically when they're ready."
                                    />
                                </View>
                            ) : null}
                        </View>
                        ) : null}

                        {/* ── Single-platform options (inline, no tabs) ────────── */}
                        {soloPlatform ? (
                            <View style={styles.section}>
                                <PlatformOptionsSection
                                    platform={soloPlatform}
                                    options={platformOptions}
                                    onChange={(patch) =>
                                        setPlatformOptions((prev) => ({ ...prev, ...patch }))
                                    }
                                    sourceCaption={caption}
                                    disabled={locked}
                                />
                            </View>
                        ) : null}

                          </>
                        )}

                        <View style={styles.bottomPad} />
                    </ScrollView>
                </KeyboardAvoidingView>

                {/* Right: split-pane comments on desktop only. Mobile uses
                    the floating overlay rendered below. */}
                {xl && (
                    <View style={styles.rightPanel}>
                        <RightSidePanel
                            mode={rightPanelMode}
                            onModeChange={setRightPanelMode}
                            containerWidth={splitWidth}
                            commentsSlot={
                                <ContentCommentsPanel
                                    contentId={contentId ?? null}
                                    onSendToAI={handleCommentToChat}
                                />
                            }
                            chatSlot={
                                <AIChatPanel
                                    module="content"
                                    contextId={contentId}
                                    focusItems={chatFocusItems}
                                    onRemoveFocusItem={(id) =>
                                        setChatFocusItems((prev) => prev.filter((f) => f.id !== id))
                                    }
                                    getLiveContent={getLiveChatContent}
                                    initialMessage={pendingChatMessage}
                                    initialImages={pendingChatImages}
                                    onInitialMessageSent={() => {
                                        setPendingChatMessage(undefined);
                                        setPendingChatImages(undefined);
                                    }}
                                    onControlsChange={handleChatControls}
                                    isCompact
                                />
                            }
                            previewSlot={
                                <PreviewPanel
                                    contentType={contentType}
                                    targetPlatforms={targetPlatforms}
                                    attachments={attachments}
                                    caption={caption}
                                    hashtags={hashtags}
                                    platformOptions={platformOptions}
                                    variationByPlatform={variationByPlatform}
                                />
                            }
                        />
                    </View>
                )}
            </View>

            {!xl && (
                <RightSidePanel
                    mode={rightPanelMode}
                    onModeChange={setRightPanelMode}
                    commentsSlot={
                        <ContentCommentsPanel
                            contentId={contentId ?? null}
                            onCollapse={() => setRightPanelMode("none")}
                            onSendToAI={handleCommentToChat}
                        />
                    }
                    chatSlot={
                        <AIChatPanel
                            module="content"
                            contextId={contentId}
                            focusItems={chatFocusItems}
                            onRemoveFocusItem={(id) =>
                                setChatFocusItems((prev) => prev.filter((f) => f.id !== id))
                            }
                            getLiveContent={getLiveChatContent}
                            initialMessage={pendingChatMessage}
                            initialImages={pendingChatImages}
                            onInitialMessageSent={() => {
                                setPendingChatMessage(undefined);
                                setPendingChatImages(undefined);
                            }}
                            onControlsChange={handleChatControls}
                            isCompact
                            onCollapse={() => setRightPanelMode("none")}
                            // Tab bar owns the bottom inset (don't double it), but this
                            // screen's AppLayout does NOT inset the top — so the panel
                            // must keep its own top inset to clear the status bar.
                            parentHandlesSafeBottom
                        />
                    }
                    previewSlot={
                        <PreviewPanel
                            contentType={contentType}
                            targetPlatforms={targetPlatforms}
                            attachments={attachments}
                            caption={caption}
                            hashtags={hashtags}
                            platformOptions={platformOptions}
                            variationByPlatform={variationByPlatform}
                            onCollapse={() => setRightPanelMode("none")}
                        />
                    }
                />
            )}

            {/* Mobile: panel surfaces live in a bottom-right speed-dial FAB.
                bottomOffset clears the 70px bottom tab bar. */}
            {!xl && (
                <RightPanelFab
                    mode={rightPanelMode}
                    onModeChange={setRightPanelMode}
                    bottomOffset={70}
                    actions={[
                        { mode: "comments", icon: faCommentDots, label: "Comments" },
                        { mode: "chat", icon: faRobot, label: "AI Chat" },
                        { mode: "preview", icon: faEye, label: "Preview" },
                    ]}
                />
            )}

            <FloatingPromptInput
                visible={magicTarget !== null}
                title={
                    magicTarget === "caption"
                        ? "Generate caption with AI"
                        : "Generate hashtags with AI"
                }
                subtitle={
                    magicTarget === "caption"
                        ? "Set the tone, or paste a draft to refine."
                        : "Describe your niche, product, or audience."
                }
                placeholder={
                    magicTarget === "caption"
                        ? "E.g. punchy and playful, highlight free shipping…"
                        : "E.g. orthopedic sandals for women, wellness niche…"
                }
                task={magicTarget === "caption" ? "caption" : "hashtag"}
                onClose={() => setMagicTarget(null)}
                onGenerate={handleMagicGenerate}
            />


            {/* Script & timeline (reel/video). Writes the page's live `script`
                state, so closing it is not a cancel — the page's Save and
                unsaved-changes guard stay the single source of truth. */}

            {selectedBrand?.id && contentId ? (
                <ShareModal
                    visible={showShareModal}
                    target={{
                        type: "content",
                        brandId: selectedBrand.id,
                        resourceId: contentId,
                    }}
                    title={title || "Untitled content"}
                    onClose={() => setShowShareModal(false)}
                />
            ) : null}

            <NoSocialsModal
                visible={showNoSocialsModal}
                onClose={() => setShowNoSocialsModal(false)}
                onConnect={() => {
                    setShowNoSocialsModal(false);
                    goToConnectedAccounts("publish_blocked");
                }}
            />
            <PublishModal
                visible={showPublishModal}
                onClose={() => setShowPublishModal(false)}
                socialAccounts={publishableAccounts}
                destinations={destinations}
                onDestinationsChange={setDestinations}
                platformOptions={platformOptions}
                onPlatformOptionsChange={setPlatformOptions}
                dateValue={date}
                onDateChange={setDate}
                timeOfPosting={timeOfPosting}
                onTimeChange={setTimeOfPosting}
                onPublish={handlePublish}
                publishing={publishing}
                readiness={publishReadiness}
                variationPlatforms={variationPlatforms}
                hideOptionPlatforms={optionsHandledElsewhere}
            />

            <VariationModal
                visible={showVariationModal}
                available={availableForVariation}
                onClose={() => setShowVariationModal(false)}
                onCreate={handleCreateVariations}
            />

            <DeletePostModal
                visible={deleteAsk}
                title={title}
                scheduledNote={status === "scheduled"}
                hasLinkedDesign={!!seedItem?.designV3Ref?.designId}
                onCancel={() => setDeleteAsk(false)}
                onConfirm={runDelete}
            />

            <UnsavedChangesModal
                visible={showLeaveConfirm}
                saving={saveState === "saving"}
                onSave={handleLeaveSave}
                onDiscard={handleLeaveDiscard}
                onCancel={() => setShowLeaveConfirm(false)}
            />
        </AppLayout>
    );
};

function useStyles(colors: ReturnType<typeof Colors>, xl: boolean) {
    const maxWidth = xl ? 860 : undefined;
    return useMemo(
        () =>
            StyleSheet.create({
                flex1: {
                    flex: 1,
                },
                scroll: {
                    paddingTop: 16,
                    paddingHorizontal: 16,
                    paddingBottom: 40,
                    ...(maxWidth ? { maxWidth, alignSelf: "center" as const, width: "100%" } : {}),
                },
                section: {
                    marginBottom: 20,
                },
                // Flashed on the section a failed publish gate points at. A
                // coloured border is the sanctioned exception to the
                // shadows-not-borders rule for validation state.
                sectionHighlighted: {
                    borderWidth: 1.5,
                    borderColor: colors.errorBorder,
                    borderRadius: 12,
                    padding: 8,
                    marginHorizontal: -8,
                },
                // ── Split layout ──────────────────────────────────────────────
                splitContainer: {
                    flex: 1,
                    flexDirection: "row",
                },
                rightPanel: {
                    // The panel owns its own width (drag-to-resize / 44px rail);
                    // this wrapper just hugs it without growing or shrinking.
                    flexShrink: 0,
                },
                // ── Header icon button (comments toggle) ──────────────────────
                iconBtn: {
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.tag,
                },
                iconBtnActive: {
                    backgroundColor: colors.primary,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.3,
                    elevation: 3,
                },
                iconBtnPressed: { opacity: 0.75 },
                // ── Header custom main (title + status badge + type) ──────────
                headerMain: {
                    flex: 1,
                    flexShrink: 1,
                    minWidth: 0,
                },
                headerTitleRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                },
                headerTitleText: {
                    flexShrink: 1,
                    fontSize: fs(22),
                    fontWeight: "700",
                    color: colors.text,
                },
                statusBadge: {
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 8,
                    flexShrink: 0,
                },
                statusBadgeText: {
                    fontSize: fs(11),
                    fontWeight: "700",
                    letterSpacing: 0.3,
                },
                headerTypeText: {
                    fontSize: fs(12),
                    fontWeight: "600",
                    color: colors.textSecondary,
                    marginTop: 2,
                    letterSpacing: 1,
                },
                headerMetaRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 6,
                    marginTop: 2,
                },
                headerMetaDot: {
                    fontSize: fs(12),
                    fontWeight: "700",
                    color: colors.textSecondary,
                },
                headerPlatformRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 8,
                },
                headerPlatformChip: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                },
                headerPlatformDot: {
                    width: 7,
                    height: 7,
                    borderRadius: 4,
                },
                headerPlatformText: {
                    fontSize: fs(12),
                    fontWeight: "600",
                    color: colors.textSecondary,
                },
                // Secondary header button (Publish) — distinct from primary Save
                publishHeaderBtn: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 10,
                    backgroundColor: colors.aliceBlue,
                },
                publishHeaderText: {
                    fontSize: fs(13),
                    fontWeight: "700",
                    color: colors.primary,
                },
                // ── In-page content heading (title + type tag) ───────────────
                fieldMetaRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    marginTop: 6,
                    paddingHorizontal: 2,
                },
                fieldMetaNote: {
                    flex: 1,
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    color: colors.textSecondary,
                },
                charCounter: {
                    fontSize: fs(11),
                    fontWeight: "600",
                    color: colors.textSecondary,
                },
                charCounterMax: {
                    color: colors.red,
                },
                card: {
                    backgroundColor: colors.card,
                    borderRadius: 14,
                    padding: 16,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                },
                cardTitle: {
                    fontSize: fs(15),
                    fontWeight: "700",
                    color: colors.text,
                    marginBottom: 4,
                },
                cardSub: {
                    fontSize: fs(12),
                    color: colors.textSecondary,
                    lineHeight: lh(18),
                    marginBottom: 12,
                },
                pressed: {
                    opacity: 0.72,
                },
                input: {
                    backgroundColor: colors.tag,
                    borderRadius: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    fontSize: fs(14),
                    color: colors.text,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 3,
                    shadowOpacity: 0.04,
                    elevation: 1,
                },
                inputFlex: {
                    flex: 1,
                },
                textAreaShort: {
                    minHeight: 70,
                    maxHeight: 140,
                },
                // Text posts are the whole content (no media), so give the body
                // room to breathe — ~7-10 lines tall before it scrolls.
                textAreaTall: {
                    minHeight: 180,
                    maxHeight: 320,
                },
                inputWithWand: {
                    flexDirection: "row",
                    gap: 8,
                    alignItems: "flex-start",
                },
                aiHintWrap: {
                    marginTop: 10,
                },
                wandBtn: {
                    width: 42,
                    height: 42,
                    borderRadius: 10,
                    backgroundColor: colors.aliceBlue,
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 4,
                    shadowOpacity: 0.06,
                    elevation: 2,
                },
                saveBtn: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 10,
                    backgroundColor: colors.primary,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.3,
                    elevation: 3,
                },
                saveBtnIcon: {
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.primary,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.3,
                    elevation: 3,
                },
                saveBtnSaved: {
                    backgroundColor: colors.statusApprovedFg,
                    shadowColor: colors.statusApprovedFg,
                },
                saveBtnText: {
                    fontSize: fs(13),
                    fontWeight: "600",
                    color: colors.onPrimary,
                },
                btnPressed: {
                    opacity: 0.72,
                },
                bottomPad: {
                    height: 40,
                },
                // ── Lock banner (scheduled / posted content) ──────────────────
                lockBanner: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    backgroundColor: colors.aliceBlue,
                    borderRadius: 12,
                    padding: 14,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                },
                lockIconWrap: {
                    width: 34,
                    height: 34,
                    borderRadius: 9,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.card,
                },
                lockBannerBody: {
                    flex: 1,
                    minWidth: 0,
                    backgroundColor: "transparent",
                },
                lockBannerTitle: {
                    fontSize: fs(14),
                    fontWeight: "700",
                    color: colors.text,
                    marginBottom: 2,
                },
                lockBannerSub: {
                    fontSize: fs(12),
                    color: colors.textSecondary,
                    lineHeight: lh(17),
                },
                unscheduleBtn: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                    borderRadius: 10,
                    backgroundColor: colors.card,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 4,
                    shadowOpacity: 0.06,
                    elevation: 2,
                },
                unscheduleBtnText: {
                    fontSize: fs(13),
                    fontWeight: "700",
                    color: colors.primary,
                },
            }),
        [colors, xl, maxWidth]
    );
}

export default CreateContentScreen;
