import AIModelSelector from "@/components/ai/AIModelSelector/AIModelSelector";
import { TokenMeterBar, TokenMeterBlock, TokenMeterNotice } from "@/components/billing/TokenMeter";
import AIAnswerControl from "@/components/shared/AIAnswerControl";
import AIChatHistory from "@/components/shared/AIChatHistory";
import MarkdownMessage from "@/components/shared/MarkdownMessage";
import { getAIChatStarter } from "@/constants/AIChatStarters";
import { useBreakpoints } from "@/hooks";
import { Focus } from "@/types/focus";
import { AIControl, AIModule, LiveContent, taskForModule, useAIChat } from "@/hooks/use-ai-chat";
import { useAIModels } from "@/hooks/use-ai-models";
import { useEntitlements } from "@/hooks/use-entitlements";
import { useAWSContext } from "@/shared-libs/contexts/aws-context.provider";
import { pickMedia } from "@/shared-libs/utils/media-picker";
import Colors from "@/shared-uis/constants/Colors";
import {
    faChevronLeft,
    faChevronRight,
    faClockRotateLeft,
    faFilm,
    faImage,
    faLock,
    faPaperPlane,
    faPenToSquare,
    faStop,
    faUpRightAndDownLeftFromCenter,
    faWandMagicSparkles,
    faXmark
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import { router } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
    ActivityIndicator,
    FlatList,
    Image,
    Keyboard,
    KeyboardAvoidingView,
    LayoutChangeEvent,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fs, IS_MOBILE_TYPE, lh } from "@/constants/Typography";
import { withAlpha } from "@/utils/color";
import { LinearGradient } from "expo-linear-gradient";
import { uploadPickedMedia } from "@/hooks/use-studio-upload";
import { useBrandContext } from "@/contexts/brand-context.provider";

// Readable column width for the conversation in the wide (split) layout — the
// chat doesn't stretch full-bleed; messages + composer sit in a centered column.
const CHAT_MAX_WIDTH = 760;

// ─── Public types (kept for backward compatibility with existing screens) ─────

export interface ChatMessage {
    id: string;
    sender: "ai" | "user";
    text: string;
    timestamp: number;
    control?: AIControl;
    /** Image URLs attached to (user) or produced by (assistant) this message. */
    images?: string[];
    /** Structured focus target(s) attached to a user message. */
    focus?: Focus[];
    /** Legacy plain-string focus (shown for old messages without `focus`). */
    focusedText?: string;
}

// Focus lives in the shared focus module (types/focus.ts). Re-exported here for
// convenience; `FocusItem` is a deprecated alias kept for existing imports.
export type { Focus, FocusArea } from "@/types/focus";
/** @deprecated use `Focus` (structured focus with a `focusArea`). */
export type FocusItem = Focus;

/**
 * The panel's two header actions, lifted out so a host (e.g. the Playground
 * page) can render them in its own PageHeader instead of the panel's header.
 * Emitted via `onControlsChange`; pair with `hideHeader` to avoid duplicates.
 */
export interface AIChatControls {
    /** Toggle the conversation history (left pane on desktop, list view on mobile). */
    toggleHistory: () => void;
    /** Start a new blank-draft chat. */
    newChat: () => void;
    /** Whether the history list is currently showing (for active-state styling). */
    historyActive: boolean;
}

interface AIChatPanelProps {
    /** Which AI module backs this panel — drives system prompt + history filter. */
    module: AIModule;
    /** Optional context inside the module (e.g. strategyId, contentId). */
    contextId?: string;

    /**
     * Thread-list scope (forwarded to useAIChat).
     * - "module" (default): only this module's (+ contextId) conversations.
     * - "all": every conversation across all modules — the Playground hub. New
     *   chats still use `module` (Playground passes "general").
     */
    scope?: "module" | "all";

    /**
     * Panel layout.
     * - "panel" (default): single column; past conversations open via the
     *   header history toggle. Used by the per-module side panels + onboarding.
     * - "split": on desktop (xl), a persistent conversation list sits to the
     *   LEFT of the chat (Claude-style); on mobile (!xl) it falls back to the
     *   "panel" behaviour so the list→tap→chat flow still works. Used by the
     *   Playground.
     */
    layout?: "panel" | "split";

    /**
     * An ambient note about what the assistant already knows, drawn directly
     * above the composer — where the attachment chips are, because it is the
     * same kind of thing: something riding along with every message.
     *
     * A node rather than data, so the panel needs no idea what a design or a
     * content is. The design studio passes an AiContextChip; nothing else
     * passes anything, and nothing is drawn.
     */
    contextChip?: ReactNode;

    /** Header label. Defaults to "AI Content Expert". */
    title?: string;

    /**
     * Open this conversation on mount instead of starting blank. Used by the
     * Playground when reached via another panel's "expand" action (deep-link with
     * a conversationId). One-shot — the user can navigate away afterwards.
     */
    initialConversationId?: string;

    /**
     * Emits the panel's header actions (history toggle + new chat) so a host can
     * render them elsewhere — e.g. the Playground surfaces them in its PageHeader
     * and passes `hideHeader` to suppress the panel's own header. Called whenever
     * the actions or their active state change. Memoize the callback to avoid
     * re-emits.
     */
    onControlsChange?: (controls: AIChatControls) => void;
    /**
     * Streaming on/off, lifted for callers that render their own waiting state
     * elsewhere on the page — the Design Studio holds an empty canvas in a
     * "generating" state and needs to know when the turn has ended without
     * producing anything, so it does not wait forever.
     */
    onBusyChange?: (busy: boolean) => void;
    /**
     * The text of a message the user just sent, before the reply.
     *
     * For a host that has to react to what was ASKED rather than to what
     * comes back — the Design Studio names an untitled film from its first
     * prompt. Fired on every send, so a host that only wants the first has
     * to decide that itself; this panel does not know what "first" means
     * for the thing it is embedded in.
     */
    onUserMessage?: (text: string) => void;
    /**
     * The live "what the AI is doing right now" label, lifted for callers that
     * show their own waiting state elsewhere on the page.
     *
     * These are REAL steps: the backend pushes a `status` frame naming each
     * tool as it runs ("Designing your visual…", "Generating an image…"), so
     * whoever renders this is reporting work, not animating a script. Empty
     * between steps, and when the turn ends.
     */
    onStatusChange?: (status: string) => void;

    /**
     * Hero (empty-draft) state, shown when `scope="all"` and no conversation is
     * open yet: a centered branded greeting + composer + quick-start chips
     * instead of a bottom-pinned welcome bubble. `heroTitle` is the big greeting;
     * `heroSuggestions` prefill the composer when tapped.
     */
    heroTitle?: string;
    heroSuggestions?: string[];

    /**
     * If provided, the panel sends this as the first message on mount (or when
     * the message string changes). Used by screens with an empty → chat
     * onboarding step. Parent should clear it after observing send.
     */
    initialMessage?: string;
    /**
     * Images to send WITH `initialMessage` — the same channel a manual send
     * uses for attached images, so a brief composed elsewhere on the page can
     * hand the AI the references it was given. Without this the composer's
     * reference tray would collect images the model never sees.
     */
    initialImages?: string[];
    /** Notified after `initialMessage` has been dispatched. */
    onInitialMessageSent?: () => void;

    /** Selection chips lifted from the editor. Same shape as before. */
    focusItems?: Focus[];
    onRemoveFocusItem?: (id: string) => void;

    /**
     * Lazily read the host editor's current (possibly unsaved) state at send
     * time. Used by the content module so every chat message carries the live
     * on-screen content (title/caption/script/attachments/…), letting the AI
     * reason about what the user sees now rather than the last-saved doc. Read
     * on demand (not via props) so keystrokes don't re-render the panel.
     */
    getLiveContent?: () => LiveContent | undefined;

    /**
     * Read-only mode. History stays fully visible and scrollable, but the
     * composer, model selector and focus chips are removed — no new activity
     * can be started. Used when the backing strategy is finalized (locked).
     */
    readOnly?: boolean;
    /**
     * What to say in place of the composer.
     *
     * The default talks about a finalized strategy, which is where
     * readOnly started. A design checked out to someone's computer is
     * read-only for an entirely different reason, and telling that user to
     * duplicate their strategy would be nonsense.
     */
    readOnlyNote?: string;

    /** Layout */
    isCompact?: boolean;
    placeholder?: string;

    /** Optional welcome line shown when there is no message history yet. */
    welcomeText?: string;

    /** Called when the user taps the collapse chevron. */
    onCollapse?: () => void;

    /**
     * When provided, a leading back button is rendered at the start of the
     * header (before the title). Used by the mobile strategy "collecting" state,
     * where the full-screen chat is otherwise a navigational dead-end.
     */
    onBack?: () => void;

    /**
     * Fired when the backend signals onboarding is complete. Used by the
     * onboarding screen to finalize the brand and navigate onward.
     */
    onOnboardingComplete?: () => void;

    /**
     * Hide the panel's own header (title + history/new-chat). Used when the host
     * screen provides its own header (e.g. onboarding) and a single thread.
     */
    hideHeader?: boolean;

    /**
     * A line under the header title, for a host that has a running status
     * to show and nowhere good to put it.
     *
     * The Design Studio had a status strip of its own above this panel,
     * which spent a band of the column on one sentence and pushed the
     * conversation down. The header already names the panel; the line
     * underneath it is where "Writing the design…" belongs.
     */
    subtitle?: string;
    /** Colours the subtitle as a problem rather than progress. */
    subtitleBad?: boolean;

    /**
     * Rendered immediately ABOVE the composer, under the thread.
     *
     * For the host's own state — work running somewhere else, a failure
     * and the action that clears it. It goes here because this is where
     * the user is looking and typing: the Design Studio put its status
     * strip at the top of the page and its retry at the very bottom of
     * the left column, and in a screen whose whole left side is a
     * conversation both were somewhere the user never looks.
     */
    composerNotice?: React.ReactNode;

    /**
     * Vertical alignment of the message list. "bottom" (default) anchors to the
     * input like a side-panel chat; "top" flows messages downward like a guided
     * wizard — better for a full-page onboarding flow with few messages.
     */
    messageAlign?: "top" | "bottom";

    /**
     * Set when the host already insets for BOTH the notch and the
     * home-indicator (e.g. it sits inside an `AppLayout` whose `safeAreaEdges`
     * include `top` AND `bottom`). The panel then skips its own safe-area
     * padding on both axes so the inset isn't applied twice. Defaults to false
     * (panel self-insets, for edge-to-edge mounts).
     */
    parentHandlesSafeArea?: boolean;

    /**
     * Set when only the BOTTOM is handled by the host — e.g. the screen sits in
     * the tab navigator (the tab bar owns the home-indicator inset) but its
     * `AppLayout` does NOT inset `top`. The panel then keeps insetting its own
     * top (so its header clears the status bar) while skipping the bottom inset
     * (which would otherwise double up above the tab bar). Ignored when
     * `parentHandlesSafeArea` is set. Defaults to false.
     */
    parentHandlesSafeBottom?: boolean;

    /**
     * Draw the header as floating chrome over the thread instead of as a
     * solid bar above it.
     *
     * The bar is a band of a narrow column spent on a title the user read
     * once. Floating, the thread owns the whole height and scrolls under
     * the controls, which keep a tinted pill behind them so they stay
     * legible over whatever passes beneath.
     *
     * Opt-in, because it is only right where the host already names the
     * screen — the Design Studio has the design's name in its page header
     * directly above, so the panel's own title is the second one. A panel
     * that IS the screen still needs its solid bar.
     */
    floatingHeader?: boolean;
}

/**
 * Pure presentation + thread management combined.
 *
 * Per the design critique:
 *  - Header stays at 3 elements: collapse chevron · title · history icon.
 *  - "New chat" lives INSIDE the conversations view (not its own header icon).
 *  - Model chip sits in the row above the input — user knows which model will
 *    answer before sending.
 *  - Conversations view is an in-panel mode swap (no extra Modal layer).
 */
const AIChatPanel: React.FC<AIChatPanelProps> = ({
    module,
    contextId,
    scope = "module",
    layout = "panel",
    contextChip,
    title = "AI Content Expert",
    heroTitle,
    heroSuggestions,
    onControlsChange,
    onBusyChange,
    onUserMessage,
    onStatusChange,
    initialConversationId,
    initialMessage,
    initialImages,
    onInitialMessageSent,
    focusItems = [],
    onRemoveFocusItem,
    getLiveContent,
    readOnly = false,
    readOnlyNote,
    isCompact = false,
    placeholder = "Ask the AI Expert...",
    welcomeText,
    onCollapse,
    onBack,
    onOnboardingComplete,
    hideHeader = false,
    floatingHeader = false,
    subtitle,
    subtitleBad = false,
    composerNotice,
    messageAlign = "bottom",
    parentHandlesSafeArea = false,
    parentHandlesSafeBottom = false,
}) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    const insets = useSafeAreaInsets();
    // On mobile (!xl) the panel mounts edge-to-edge (full-screen chat or the
    // floating sheet), so it must inset for the notch/home-indicator itself.
    // On desktop the surrounding AppLayout already handles safe area — as does
    // any host that opts in (which would otherwise double up). Top and bottom
    // are decoupled: a tab-hosted screen (`parentHandlesSafeBottom`) keeps its
    // top inset but lets the tab bar own the bottom.
    const selfInsetTop = !xl && !parentHandlesSafeArea;
    const selfInsetBottom = !xl && !parentHandlesSafeArea && !parentHandlesSafeBottom;
    const safeTop = selfInsetTop ? insets.top : 0;
    const rawSafeBottom = selfInsetBottom ? insets.bottom : 0;

    // While the keyboard is open it already covers the home-indicator area, so
    // the composer's own bottom safe-area inset would just float the input above
    // the keyboard — a visible double-padded gap. Collapse the inset whenever the
    // keyboard is up; restore it when hidden so the composer still clears the
    // home indicator. (Driven by keyboardWill* on iOS / keyboardDid* on Android
    // to stay in sync with the KeyboardAvoidingView animation.)
    const [keyboardVisible, setKeyboardVisible] = useState(false);
    useEffect(() => {
        if (Platform.OS === "web") return;
        const showEvt = Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
        const hideEvt = Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";
        const showSub = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
        const hideSub = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);
    const safeBottom = keyboardVisible ? 0 : rawSafeBottom;

    // How tall the floating header is, measured rather than assumed: it
    // carries a subtitle on some screens and not others, and a guess that
    // is too small clips the oldest message under the controls while one
    // that is too large leaves the band this change exists to remove.
    // Zero until it is measured, and zero forever when the header does not
    // float — nothing then reserves any space.
    const [floatHeaderH, setFloatHeaderH] = useState(0);
    const onFloatHeaderLayout = useCallback(
        (e: LayoutChangeEvent) => {
            if (!floatingHeader) return;
            const h = Math.round(e.nativeEvent.layout.height);
            setFloatHeaderH((prev) => (prev === h ? prev : h));
        },
        [floatingHeader]
    );
    // The thread reserves the header's height whenever the header floats.
    // Safe to decide before the view mode is known: the two styles it feeds
    // (the message list and the empty state) belong to the chat view, and
    // the history list uses neither.
    const headerInset = floatingHeader ? floatHeaderH : 0;
    const styles = useStyles(colors, isCompact, safeTop, safeBottom, messageAlign, headerInset);

    // KeyboardAvoidingView's `padding` math is `frame.y + frame.height - keyboardY`,
    // where `frame.y` is the view's PARENT-relative offset but `keyboardY` is in
    // screen space. So whenever a parent pushes this panel down (e.g. the host
    // AppLayout's top safe-area inset on the full-screen strategy chat), the avoided
    // height comes up short by exactly that gap and the keyboard overlaps the
    // composer. `keyboardVerticalOffset` exists to compensate — we measure our own
    // on-screen Y and feed it back, which self-corrects in every mount context
    // (full-screen, floating sheet, split-pane) without hardcoding inset assumptions.
    // iOS-only: Android/web use `height` behaviour + system resize, which don't need it.
    const rootRef = useRef<View>(null);
    const [kbVerticalOffset, setKbVerticalOffset] = useState(0);
    const measureKbOffset = useCallback(() => {
        if (Platform.OS !== "ios") return;
        rootRef.current?.measureInWindow((_x, y) => {
            if (typeof y === "number" && Number.isFinite(y)) {
                setKbVerticalOffset((prev) => (Math.abs(prev - y) > 1 ? y : prev));
            }
        });
    }, []);

    // ── Real AI thread state ─────────────────────────────────────────────────
    const {
        threads,
        activeThreadId,
        messages: aiMessages,
        streamingContent,
        isStreaming,
        statusLabel,
        loading,
        initializing,
        hasMore,
        loadOlder,
        sendMessage,
        loadThread,
        startNewChat,
        renameThread,
        deleteThread,
        refreshThreads,
        stopStreaming,
    } = useAIChat({
        module,
        contextId,
        scope,
        // Playground (scope "all") opens to a blank placeholder chat — it does
        // NOT resume the most recent conversation. The user opens past chats
        // explicitly from the history pane.
        autoOpenLatest: !initialMessage && scope !== "all",
        onOnboardingComplete,
    });

    // Which task's models to offer. The OPEN CONVERSATION decides it, not this
    // panel's own module: the Playground (module "general") lists every thread
    // across modules, so continuing a content thread there must still offer the
    // design models — the backend reads the module off the conversation
    // document, not off what the panel thinks it is. Falls back to the panel's
    // module for a chat that does not exist yet.
    const activeModule =
        threads.find((t) => t.id === activeThreadId)?.module ?? module;
    const { models, selectedModel, setSelectedModel } = useAIModels(taskForModule(activeModule));

    // Org AI-token pressure. When exhausted, the composer is replaced by an
    // in-context block (Upgrade / Add top-up) — we do NOT navigate away.
    const { tokens } = useEntitlements();
    const tokensExhausted = !readOnly && tokens.state === "exhausted";

    // The conversation is still wiring up (resolving brand, fetching threads,
    // loading history). Show a loader and keep the composer disabled until ready.
    const notReady = initializing || loading;

    // Mode toggle: chat (default) vs history list.
    const [viewMode, setViewMode] = useState<"chat" | "history">("chat");

    // Two-pane (Claude-style) layout only on desktop. On mobile (!xl) we fall
    // back to the single-column panel where the list lives behind the header
    // toggle. In split mode the right pane is always the chat; the LEFT history
    // pane is a closable column toggled by the header clock icon (closed by
    // default, so the panel opens to the empty placeholder chat).
    const splitMode = layout === "split" && xl;
    const effectiveViewMode = splitMode ? "chat" : viewMode;
    // Floating is for the THREAD. The history view is a list of rows, not
    // something to see through: floating the bar over it would just hide its
    // first row behind the controls, with no scroll under them to justify it.
    const headerFloats = floatingHeader && effectiveViewMode === "chat";
    const [historyOpen, setHistoryOpen] = useState(false);

    // Header clock icon: in split mode it opens/closes the left list; in the
    // single-column panel it toggles the whole view between chat and history
    // (toggle, not one-way, so a host header has a way back to chat too).
    const onToggleHistory = useCallback(() => {
        if (splitMode) setHistoryOpen((v) => !v);
        else setViewMode((v) => (v === "history" ? "chat" : "history"));
    }, [splitMode]);
    // Whether the history list is currently visible (drives active styling).
    const historyActive = splitMode ? historyOpen : viewMode === "history";

    // Chat-pane header label. In the Playground (scope "all") the list mixes
    // many conversations, so the header names the ACTIVE one rather than the
    // panel; per-module panels keep their fixed `title`.
    const activeThread = threads.find((t) => t.id === activeThreadId);
    const chatLabel = scope === "all" ? (activeThread?.title?.trim() || "New conversation") : title;
    const headerLabel = effectiveViewMode === "history" ? "Chat history" : chatLabel;

    // Hero (empty-state) copy comes from the per-module starter map, but any of
    // the three pieces can be overridden per-mount via props.
    const starter = getAIChatStarter(module);
    const resolvedHeroTitle = heroTitle ?? starter.heading;
    const resolvedHeroDescription = welcomeText ?? starter.description;
    const heroSuggestionList = heroSuggestions ?? starter.templates;

    // True from the moment a queued initial message is dispatched until its
    // content is on screen. sendMessage creates the thread over HTTP first, so
    // there's a ~1-2s window where the history subscription hasn't started yet
    // (notReady is already false) and the optimistic user bubble hasn't been
    // added — without this the panel would render an empty chat. Keeping the
    // loader up across this window is what avoids the "blank panel" on first open.
    const [startingConversation, setStartingConversation] = useState(false);

    // True until a deep-linked `initialConversationId` (Playground "expand") has
    // been opened — keeps the loader up (and the hero suppressed) so the target
    // conversation slides in directly instead of flashing the empty state.
    const [pendingInitialOpen, setPendingInitialOpen] = useState(!!initialConversationId);
    const openedInitialRef = useRef(false);
    useEffect(() => {
        if (!initialConversationId || openedInitialRef.current) return;
        openedInitialRef.current = true;
        loadThread(initialConversationId);
        setPendingInitialOpen(false);
    }, [initialConversationId, loadThread]);

    // Auto-send any queued initial message exactly once — but only after the
    // conversation has finished initializing, so it lands cleanly in the thread.
    const sentInitialRef = useRef<string | null>(null);
    useEffect(() => {
        // Reset the guard when the queued message is cleared, so the SAME message
        // text can be auto-sent again later (e.g. the same AI directive applied to
        // a different element).
        if (!initialMessage) {
            sentInitialRef.current = null;
            return;
        }
        if (readOnly) return; // locked strategy — never start a new turn
        if (tokensExhausted) return; // out of AI tokens — block shows instead
        if (notReady) return;
        if (sentInitialRef.current === initialMessage) return;
        sentInitialRef.current = initialMessage;
        setStartingConversation(true);
        // Attach the current focus items to the auto-sent message, just like a
        // manual send does, then clear them.
        sendMessage(initialMessage, focusItems, selectedModel, initialImages, getLiveContent?.());
        focusItems.forEach((f) => onRemoveFocusItem?.(f.id));
        onInitialMessageSent?.();
    }, [initialMessage, initialImages, notReady, sendMessage, selectedModel, onInitialMessageSent]);

    // Drop the starting flag as soon as the conversation shows life — the first
    // message lands (optimistic bubble or committed history) or the assistant
    // starts streaming.
    useEffect(() => {
        if (startingConversation && (aiMessages.length > 0 || isStreaming)) {
            setStartingConversation(false);
        }
    }, [startingConversation, aiMessages.length, isStreaming]);

    // Render-time "still wiring up" flag. Covers three windows: the conversation
    // initializing/loading (notReady), the single frame between ready and the
    // dispatch effect firing (a queued initial message not yet sent), and the
    // HTTP thread-creation window (startingConversation).
    const initialPending =
        !!initialMessage && !readOnly && sentInitialRef.current !== initialMessage;
    const busy = notReady || initialPending || startingConversation || pendingInitialOpen;

    // Centered hero empty state — shown for ANY module (and the Playground) when
    // there's no conversation yet, instead of a lone welcome bubble. As soon as
    // the user sends, an optimistic bubble lands / isStreaming flips and the hero
    // gives way to the normal thread view. Guards:
    //  - `!busy`: wait for load to settle so a module panel that auto-resumes its
    //    latest thread doesn't flash the hero first.
    //  - `!initialMessage`: hosts that auto-send a first message (strategy create
    //    flow) skip the hero so it isn't shown for a frame before dispatch.
    //  - `messageAlign === "bottom"`: excludes the onboarding wizard (top-aligned),
    //    which has its own guided layout.
    const showHero =
        !busy &&
        !initialMessage &&
        messageAlign === "bottom" &&
        !activeThreadId &&
        aiMessages.length === 0 &&
        !isStreaming &&
        !readOnly &&
        !tokensExhausted;

    // ── Compose state ────────────────────────────────────────────────────────
    const [input, setInput] = useState("");
    const listRef = useRef<FlatList>(null);
    const { uploadFileUri } = useAWSContext();
    // Needed only for a video: it is filed against the brand's media library,
    // which is what gives it an id and an ingest.
    const { selectedBrand } = useBrandContext();
    const brandId = selectedBrand?.id;

    // Pending attachments for the next message: picked locally, uploaded to S3,
    // shown as chips until the message is sent. Send is blocked while uploading.
    //
    // ── Two kinds, two destinations ──────────────────────────────────────
    // An image rides on the message as a URL, because the model can look at
    // it. A video cannot be looked at: it goes to the brand's media library
    // instead, whose confirm step starts the ingest (probe, stills,
    // transcript, shot list) — and the message carries the ASSET ID as a
    // focus, so the model reads what was learned with get_footage. Sending
    // a video URL to a multimodal model gets nothing at all.
    type PendingImage = {
        key: string;
        uri: string;
        url?: string;
        uploading: boolean;
        failed?: boolean;
        /** Set for a video: the media-library id get_footage takes. */
        assetId?: string;
        kind: "image" | "video";
    };
    const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
    const uploadingImages = pendingImages.some((p) => p.uploading);
    const readyImageUrls = useMemo(
        () => pendingImages.filter((p) => p.kind === "image" && p.url).map((p) => p.url as string),
        [pendingImages]
    );
    // Attached videos become focus items at send time, beside whatever the
    // host was already focused on.
    const footageFocus: Focus[] = useMemo(
        () =>
            pendingImages
                .filter((p) => p.kind === "video" && p.assetId)
                .map((p) => ({
                    id: `footage-${p.assetId}`,
                    focusText: "Attached video",
                    focusArea: { type: "footage", assetId: p.assetId as string } as const,
                })),
        [pendingImages]
    );

    // Full-screen image preview (tap any thumbnail to zoom).
    const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

    const handleAttach = useCallback(async () => {
        if (readOnly || tokensExhausted || busy) return;
        try {
            const picked = await pickMedia("all");
            if (!picked) return;
            const kind = picked.type === "video" ? "video" : "image";
            const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
            setPendingImages((prev) => [...prev, { key, uri: picked.uri, uploading: true, kind }]);
            try {
                if (kind === "video") {
                    // Into the media library, not the generic attachment
                    // bucket: the confirm step inside this is what starts the
                    // ingest, and an upload that skips it leaves footage
                    // nothing can answer questions about.
                    if (!brandId) throw new Error("no brand");
                    const up = await uploadPickedMedia(picked, brandId);
                    if (!up.mediaId) throw new Error("no media id");
                    setPendingImages((prev) =>
                        prev.map((p) =>
                            p.key === key
                                ? { ...p, url: up.url, assetId: up.mediaId, uploading: false }
                                : p
                        )
                    );
                    return;
                }
                const uploaded = await uploadFileUri({
                    id: picked.assetId ?? picked.uri,
                    localUri: picked.uri,
                    uri: picked.uri,
                    type: picked.type,
                });
                setPendingImages((prev) =>
                    prev.map((p) => (p.key === key ? { ...p, url: uploaded.imageUrl, uploading: false } : p))
                );
            } catch {
                setPendingImages((prev) =>
                    prev.map((p) => (p.key === key ? { ...p, uploading: false, failed: true } : p))
                );
            }
        } catch {
            // picker error — ignore
        }
    }, [readOnly, tokensExhausted, busy, uploadFileUri, brandId]);

    const removePendingImage = useCallback((key: string) => {
        setPendingImages((prev) => prev.filter((p) => p.key !== key));
    }, []);

    // ── Adapt AIMessage[] (+ live stream) to ChatMessage[] for rendering ────
    const messages: ChatMessage[] = useMemo(() => {
        const out: ChatMessage[] = aiMessages.map((m, i) => ({
            // Key by the message's own identity (Firestore doc id, or the
            // optimistic clientMsgId) so a committed message and its transient
            // twin can never render under two different keys. Falls back to a
            // role+timestamp composite only when neither id exists.
            id: m.id ?? m.clientMsgId ?? `m-${m.role}-${m.timestamp}-${i}`,
            sender: m.role === "user" ? "user" : "ai",
            text: m.content,
            timestamp: m.timestamp,
            control: m.control,
            focus: m.focus,
            focusedText: m.focusedText,
            images: m.images && m.images.length > 0
                ? m.images
                : m.imageUrl
                    ? [m.imageUrl]
                    : undefined,
        }));
        if (isStreaming && streamingContent) {
            out.push({
                id: "streaming",
                sender: "ai",
                text: streamingContent,
                timestamp: Date.now(),
            });
        }
        if (out.length === 0 && welcomeText) {
            return [
                { id: "welcome", sender: "ai", text: welcomeText, timestamp: Date.now() },
            ];
        }
        return out;
    }, [aiMessages, isStreaming, streamingContent, welcomeText]);

    const isAITyping = isStreaming && !streamingContent;

    // Default chat is rendered into an inverted FlatList — newest item sits at
    // index 0 and lands at the visual bottom. That gives us "scroll lands at
    // the bottom on load" + "scrolling up loads older messages" for free, and
    // avoids the scroll-jump that prepending items to a non-inverted list
    // causes when `loadOlder` resolves.
    //
    // Wizard mode (`messageAlign === "top"`) intentionally keeps the
    // top-down flow — onboarding only has a handful of messages.
    const isInverted = messageAlign === "bottom";
    const renderedMessages = useMemo(
        () => (isInverted ? [...messages].reverse() : messages),
        [messages, isInverted]
    );

    // ── Send handler ─────────────────────────────────────────────────────────
    const handleSend = () => {
        const trimmed = input.trim();
        if (readOnly || tokensExhausted || isStreaming || busy || uploadingImages) return;
        if (!trimmed && readyImageUrls.length === 0 && footageFocus.length === 0) return;
        // Starting a brand-new conversation (e.g. from the hero/starter) requires
        // an async createThread round-trip before streaming begins. Flip on the
        // loader now so the user leaves the starter immediately instead of sitting
        // on it with no feedback; the effect below clears it once the optimistic
        // bubble lands / streaming starts. Clear it too if the send never goes out.
        const startingNew = !activeThreadId;
        if (startingNew) setStartingConversation(true);
        // After the guards, so a send this panel refuses does not count,
        // and before the await, so the host reacts at the same moment the
        // user's own bubble appears rather than when the reply lands.
        // ⚠️ A send that fails LATER still fires this: the host is being
        // told what the user asked for, not that it arrived.
        if (trimmed) onUserMessage?.(trimmed);
        sendMessage(
            trimmed,
            [...focusItems, ...footageFocus],
            selectedModel,
            readyImageUrls.length > 0 ? readyImageUrls : undefined,
            getLiveContent?.()
        )
            .then((sent) => {
                if (startingNew && !sent) setStartingConversation(false);
            })
            .catch(() => {
                if (startingNew) setStartingConversation(false);
            });
        setInput("");
        setPendingImages([]);
        focusItems.forEach((f) => onRemoveFocusItem?.(f.id));
    };

    const canSend =
        !isStreaming &&
        !busy &&
        !uploadingImages &&
        (!!input.trim() || readyImageUrls.length > 0 || footageFocus.length > 0);

    // ── History view helpers ─────────────────────────────────────────────────
    useEffect(() => {
        if (viewMode === "history") refreshThreads();
    }, [viewMode, refreshThreads]);

    const onPickThread = (id: string) => {
        loadThread(id);
        setViewMode("chat");
        setHistoryOpen(false);
    };

    // "New chat" starts a blank draft — no conversation is persisted until the
    // user sends their first message (sendMessage creates it lazily). Until then
    // the panel shows the empty/welcome state.
    const onNewChat = useCallback(() => {
        startNewChat();
        setViewMode("chat");
        setHistoryOpen(false);
    }, [startNewChat]);

    // Surface the two header actions to a host (Playground → PageHeader). Re-emits
    // only when a handler identity or the active state actually changes.
    useEffect(() => {
        onControlsChange?.({ toggleHistory: onToggleHistory, newChat: onNewChat, historyActive });
    }, [onControlsChange, onToggleHistory, onNewChat, historyActive]);

    // Report streaming state to a parent that renders its own waiting UI.
    useEffect(() => {
        onBusyChange?.(isStreaming);
    }, [isStreaming, onBusyChange]);

    useEffect(() => {
        onStatusChange?.(statusLabel);
    }, [statusLabel, onStatusChange]);

    // "Expand" — open the active conversation in the full Playground. Deep-links
    // with its id so the Playground opens it by default. Only meaningful from a
    // module panel (the Playground IS the expanded view), and only when a
    // conversation is actually open.
    const canExpand = scope !== "all" && !!activeThreadId;
    const onExpand = useCallback(() => {
        if (!activeThreadId) return;
        router.push({ pathname: "/playground", params: { conversationId: activeThreadId } });
    }, [activeThreadId]);

    // Send a control's answer back through the normal chat path as a user turn.
    const handleControlSubmit = (text: string) => {
        if (!text.trim() || isStreaming) return;
        sendMessage(text, undefined, selectedModel, undefined, getLiveContent?.());
    };

    // ── Render helpers ───────────────────────────────────────────────────────
    const renderMessage = ({ item, index }: { item: ChatMessage; index: number }) => {
        const isAI = item.sender === "ai";
        // An answer control is actionable only on the latest message — once the
        // user replies, a new message follows and the stale control disappears.
        // In inverted mode the latest message is at index 0; otherwise it's
        // the last item in the list.
        const isLatest = isInverted
            ? index === 0
            : index === renderedMessages.length - 1;
        const showControl = isAI && !!item.control && isLatest && !isStreaming && !readOnly;
        return (
            <View style={[styles.messageRow, isAI ? styles.aiRow : styles.userRow]}>
                <View style={[styles.messageColumn, isAI ? styles.messageColumnAI : styles.messageColumnUser]}>
                    {!isAI && item.focus && item.focus.length > 0
                        ? item.focus.map((f) => (
                              <View key={f.id} style={styles.refChip}>
                                  <View style={styles.refAccent} />
                                  <Text style={styles.refText} numberOfLines={3}>
                                      {f.focusText}
                                  </Text>
                              </View>
                          ))
                        : !isAI && !!item.focusedText && (
                              <View style={styles.refChip}>
                                  <View style={styles.refAccent} />
                                  <Text style={styles.refText} numberOfLines={4}>
                                      {item.focusedText}
                                  </Text>
                              </View>
                          )}
                    {item.images && item.images.length > 0 && (
                        <View style={[styles.imageGrid, isAI ? styles.imageGridAI : styles.imageGridUser]}>
                            {item.images.map((url, idx) => (
                                <Pressable
                                    key={`${url}-${idx}`}
                                    onPress={() => setLightboxUrl(url)}
                                    style={styles.imageThumb}
                                    accessibilityRole="imagebutton"
                                    accessibilityLabel="View image"
                                >
                                    <Image source={{ uri: url }} style={styles.imageThumbImg} resizeMode="cover" />
                                </Pressable>
                            ))}
                        </View>
                    )}
                    {!!item.text && (
                        <View style={[styles.bubble, isAI ? styles.aiBubble : styles.userBubble]}>
                            {isAI ? (
                                <MarkdownMessage content={item.text} compact={isCompact} />
                            ) : (
                                <Text style={[styles.bubbleText, styles.userText]}>
                                    {item.text}
                                </Text>
                            )}
                        </View>
                    )}
                    {showControl && item.control && (
                        <AIAnswerControl
                            control={item.control}
                            disabled={isStreaming}
                            onSubmit={handleControlSubmit}
                        />
                    )}
                </View>
            </View>
        );
    };

    // Token notice + pending-image chips + composer. Extracted so the same
    // composer renders both at the bottom of an active thread AND centered in
    // the hero empty state.
    const composerStack = (
        <>
            {/* The host's own state, directly over the box being typed in. */}
            {!!composerNotice && (
                <View style={splitMode ? styles.centered : undefined}>{composerNotice}</View>
            )}

            {/* Low / critical token warning — non-blocking. */}
            <View style={splitMode ? styles.centered : undefined}>
                <TokenMeterNotice tokens={tokens} />
            </View>

            {/*
                Above the pending attachments, not below: this one is standing
                context and they are this message's, so reading downward goes
                from what is always there to what was just added.
            */}
            {!!contextChip && (
                <View style={splitMode ? styles.centered : undefined}>{contextChip}</View>
            )}

            {/* Pending image attachments — chips with upload spinner + remove */}
            {pendingImages.length > 0 && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={[styles.attachBar, splitMode && styles.centered]}
                    contentContainerStyle={styles.attachBarContent}
                >
                    {pendingImages.map((p) => (
                        <View key={p.key} style={styles.attachChip}>
                            {/* A video has no thumbnail to show here — the
                                picker hands back a file URI, not a poster —
                                so it gets a film mark instead of an <Image>
                                that would render as a blank square. */}
                            {p.kind === "video" ? (
                                <View style={[styles.attachThumb, styles.attachVideo]}>
                                    <FontAwesomeIcon icon={faFilm} size={16} color={colors.primary} />
                                </View>
                            ) : (
                                <Image source={{ uri: p.uri }} style={styles.attachThumb} resizeMode="cover" />
                            )}
                            {p.uploading && (
                                <View style={styles.attachOverlay}>
                                    <ActivityIndicator size="small" color={colors.onPrimary} />
                                </View>
                            )}
                            {p.failed && (
                                <View style={styles.attachOverlay}>
                                    <Text style={styles.attachFailedText}>!</Text>
                                </View>
                            )}
                            <Pressable
                                onPress={() => removePendingImage(p.key)}
                                style={styles.attachRemove}
                                hitSlop={6}
                                accessibilityLabel="Remove attachment"
                            >
                                <FontAwesomeIcon icon={faXmark} size={9} color={colors.onPrimary} />
                            </Pressable>
                        </View>
                    ))}
                </ScrollView>
            )}

            {/* Composer — full-width input on top, controls (image, model,
                tokens, send) on a roomy row below for easy mobile tapping. */}
            <View style={[styles.inputArea, splitMode && styles.centered]}>
                <View style={styles.composer}>
                    {/* ── No length cap on the composer ───────────────────
                        There was a maxLength of 1000 here, and it did the
                        one thing a silent cap always does: a pasted prompt
                        longer than it arrived with the end missing, with
                        nothing said and no way to tell from the box that
                        anything had been dropped. The user then sends half
                        a prompt and reads the answer to it.

                        Nothing else wanted the limit. The backend puts no
                        cap on a message, and the cost of a long one is
                        already metered against the org's token wallet,
                        which is the honest place for it. */}
                    <TextInput
                        style={styles.input}
                        placeholder={busy ? "Getting ready…" : placeholder}
                        placeholderTextColor={colors.textSecondary}
                        value={input}
                        onChangeText={setInput}
                        editable={!busy}
                        multiline
                        onKeyPress={(e: any) => {
                            // Web: Enter sends, Shift+Enter inserts a newline.
                            // Native multiline behaviour is left untouched.
                            if (
                                Platform.OS === "web" &&
                                e?.nativeEvent?.key === "Enter" &&
                                !e?.nativeEvent?.shiftKey
                            ) {
                                e.preventDefault?.();
                                handleSend();
                            }
                        }}
                    />
                    <View style={styles.composerControls}>
                        <Pressable
                            style={({ pressed }) => [
                                styles.attachBtn,
                                pressed && styles.attachBtnPressed,
                                busy && styles.sendBtnDisabled,
                            ]}
                            onPress={handleAttach}
                            disabled={busy}
                            hitSlop={8}
                            accessibilityLabel="Attach image"
                        >
                            <FontAwesomeIcon icon={faImage} size={18} color={colors.primary} />
                        </Pressable>
                        <View style={styles.modelStripGrow}>
                            <AIModelSelector
                                models={models}
                                selectedModel={selectedModel}
                                onSelect={setSelectedModel}
                                compact
                                surface="chat_panel"
                                task={taskForModule(activeModule)}
                            />
                        </View>
                        <TokenMeterBar tokens={tokens} />
                        {isStreaming ? (
                            // Mid-generation: the send action becomes a Stop control so
                            // the user can interrupt and get control back immediately.
                            <Pressable
                                style={({ pressed }) => [styles.sendBtn, pressed && styles.sendBtnPressed]}
                                onPress={stopStreaming}
                                hitSlop={8}
                                accessibilityLabel="Stop generating"
                            >
                                <FontAwesomeIcon icon={faStop} size={14} color={colors.onPrimary} />
                            </Pressable>
                        ) : (
                            <Pressable
                                style={({ pressed }) => [
                                    styles.sendBtn,
                                    pressed && styles.sendBtnPressed,
                                    !canSend && styles.sendBtnDisabled,
                                ]}
                                onPress={handleSend}
                                disabled={!canSend}
                                hitSlop={8}
                                accessibilityLabel="Send message"
                            >
                                <FontAwesomeIcon icon={faPaperPlane} size={16} color={colors.onPrimary} />
                            </Pressable>
                        )}
                    </View>
                </View>
            </View>
        </>
    );

    return (
        <View
            ref={rootRef}
            style={[styles.container, splitMode && styles.containerSplit]}
            onLayout={measureKbOffset}
        >
            {/* Closable conversation list (desktop split layout only). Hidden by
            default; toggled open by the header clock icon. */}
            {splitMode && historyOpen && (
                <View style={styles.historyPane}>
                    <View style={styles.historyPaneHeader}>
                        <Text style={styles.historyPaneTitle} numberOfLines={1}>Conversations</Text>
                        <Pressable
                            onPress={() => setHistoryOpen(false)}
                            style={({ pressed }) => [
                                    styles.iconBtn,
                                    headerFloats && styles.iconBtnFloat,
                                    pressed && styles.iconBtnPressed,
                                ]}
                            accessibilityRole="button"
                            accessibilityLabel="Close conversations"
                            hitSlop={6}
                        >
                            <FontAwesomeIcon icon={faXmark} size={14} color={colors.textSecondary} />
                        </Pressable>
                    </View>
                    <AIChatHistory
                        threads={threads}
                        activeThreadId={activeThreadId}
                        onPickThread={onPickThread}
                        onNewChat={onNewChat}
                        onRenameThread={renameThread}
                        onDeleteThread={deleteThread}
                        showModuleBadge={scope === "all"}
                    />
                </View>
            )}
            <KeyboardAvoidingView
                style={styles.fill}
                behavior={Platform.OS === "ios" ? "padding" : "height"}
                keyboardVerticalOffset={kbVerticalOffset}
            >
                {/* ── Header — capped at 3 elements (per design critique) ───── */}
                {!hideHeader && (
                    <View
                        style={[styles.panelHeader, headerFloats && styles.panelHeaderFloat]}
                        onLayout={onFloatHeaderLayout}
                        // Floating, the bar spans the panel but only its
                        // controls are there — a transparent strip that ate
                        // presses would make the top of the thread dead to
                        // the touch.
                        pointerEvents={headerFloats ? "box-none" : "auto"}
                    >
                        {/* ── The fade, and why a plain transparent header
                            does not work ─────────────────────────────────
                            A thread is full-width text and the controls are
                            three icons and a title: leave the gaps between
                            them clear and a message does not pass BEHIND the
                            header, it collides with it — "Design Studio" and
                            "…it'll appear beside you shortly" on the same
                            line, both legible, neither readable.

                            So the strip is a gradient from the panel's own
                            colour at the top to nothing at the bottom. Text
                            dissolves into it on the way up instead of
                            crashing into the title, and the thread is still
                            visibly running underneath — which is the whole
                            point of floating the header. */}
                        {headerFloats && (
                            <LinearGradient
                                colors={[colors.card, withAlpha(colors.card, 0.92), withAlpha(colors.card, 0)]}
                                locations={[0, 0.6, 1]}
                                style={styles.panelHeaderScrim}
                                pointerEvents="none"
                            />
                        )}
                        {onBack && (
                            <Pressable
                                onPress={onBack}
                                style={({ pressed }) => [
                                    styles.iconBtn,
                                    headerFloats && styles.iconBtnFloat,
                                    pressed && styles.iconBtnPressed,
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Go back"
                                hitSlop={6}
                            >
                                <FontAwesomeIcon icon={faChevronLeft} size={14} color={colors.text} />
                            </Pressable>
                        )}
                        {onCollapse && (
                            <Pressable
                                onPress={onCollapse}
                                style={({ pressed }) => [
                                    styles.iconBtn,
                                    headerFloats && styles.iconBtnFloat,
                                    pressed && styles.iconBtnPressed,
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Collapse panel"
                                hitSlop={6}
                            >
                                <FontAwesomeIcon icon={faChevronRight} size={11} color={colors.textSecondary} />
                            </Pressable>
                        )}
                        <View
                            style={[
                                styles.panelHeaderText,
                                headerFloats && styles.panelHeaderPill,
                            ]}
                        >
                            <Text style={styles.panelHeaderLabel} numberOfLines={1}>
                                {headerLabel}
                            </Text>
                            {/* Only in the conversation, never over the
                                history list: a status about the thing on
                                screen is wrong when the screen is a list of
                                other conversations. */}
                            {!!subtitle && effectiveViewMode === "chat" && (
                                <Text
                                    style={[
                                        styles.panelHeaderSub,
                                        subtitleBad && styles.panelHeaderSubBad,
                                    ]}
                                    numberOfLines={1}
                                >
                                    {subtitle}
                                </Text>
                            )}
                        </View>
                        {/* ── Why the floating header needs a spacer ──────
                            Docked, the title block is `flex: 1` and pushes
                            the trailing icons to the right edge on its own.
                            Floating, the same block becomes a PILL that has
                            to hug its words — a full-width bar over the
                            thread would be a title with a long transparent
                            tail, not a label. Turning the growth off is what
                            makes it hug, and it also leaves nothing pushing:
                            the icons collapsed against the title, floating
                            in the middle of the panel with empty space to
                            their right.

                            So the push moves here, where it costs the pill
                            nothing. Floating only — docked, a second
                            flexible child would fight the title block for
                            the same space. */}
                        {headerFloats && <View style={styles.panelHeaderPush} pointerEvents="none" />}
                        {effectiveViewMode === "chat" ? (
                            <>
                                {canExpand && (
                                    <Pressable
                                        onPress={onExpand}
                                        style={({ pressed }) => [
                                    styles.iconBtn,
                                    headerFloats && styles.iconBtnFloat,
                                    pressed && styles.iconBtnPressed,
                                ]}
                                        accessibilityRole="button"
                                        accessibilityLabel="Expand in Playground"
                                        hitSlop={6}
                                    >
                                        <FontAwesomeIcon icon={faUpRightAndDownLeftFromCenter} size={13} color={colors.text} />
                                    </Pressable>
                                )}
                                <Pressable
                                    onPress={onToggleHistory}
                                    style={({ pressed }) => [
                                        styles.iconBtn,
                                        headerFloats && styles.iconBtnFloat,
                                        (pressed || historyActive) && styles.iconBtnPressed,
                                    ]}
                                    accessibilityRole="button"
                                    accessibilityLabel="Open past conversations"
                                    hitSlop={6}
                                >
                                    <FontAwesomeIcon icon={faClockRotateLeft} size={14} color={colors.text} />
                                </Pressable>
                                <Pressable
                                    onPress={onNewChat}
                                    style={({ pressed }) => [
                                    styles.iconBtn,
                                    headerFloats && styles.iconBtnFloat,
                                    pressed && styles.iconBtnPressed,
                                ]}
                                    accessibilityRole="button"
                                    accessibilityLabel="Start a new chat"
                                    hitSlop={6}
                                >
                                    <FontAwesomeIcon icon={faPenToSquare} size={14} color={colors.text} />
                                </Pressable>
                            </>
                        ) : (
                            <Pressable
                                onPress={() => setViewMode("chat")}
                                style={({ pressed }) => [
                                    styles.iconBtn,
                                    headerFloats && styles.iconBtnFloat,
                                    pressed && styles.iconBtnPressed,
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel="Back to chat"
                                hitSlop={6}
                            >
                                <FontAwesomeIcon icon={faChevronLeft} size={12} color={colors.text} />
                            </Pressable>
                        )}
                    </View>
                )}

                {effectiveViewMode === "history" ? (
                    <AIChatHistory
                        threads={threads}
                        activeThreadId={activeThreadId}
                        onPickThread={onPickThread}
                        onNewChat={onNewChat}
                        onRenameThread={renameThread}
                        onDeleteThread={deleteThread}
                        showModuleBadge={scope === "all"}
                    />
                ) : showHero ? (
                    // ── Hero empty state (Playground draft) ──────────────────────
                    // Centered greeting + composer + quick-start chips. Replaced by
                    // the normal thread view the moment the user sends.
                    <ScrollView
                        style={styles.fill}
                        contentContainerStyle={styles.heroScroll}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={styles.heroInner}>
                            {/* <View style={styles.heroIcon}>
                                <FontAwesomeIcon icon={faWandMagicSparkles} size={24} color={colors.onPrimary} />
                            </View> */}
                            <Text style={styles.heroTitle}>{resolvedHeroTitle}</Text>
                            {!!resolvedHeroDescription && (
                                <Text style={styles.heroSubtitle}>{resolvedHeroDescription}</Text>
                            )}
                            <View style={styles.heroComposer}>{composerStack}</View>
                            {heroSuggestionList.length > 0 && (
                                <View style={styles.heroChips}>
                                    {heroSuggestionList.map((s) => (
                                        <Pressable
                                            key={s}
                                            onPress={() => setInput(s)}
                                            style={({ pressed }) => [styles.heroChip, pressed && styles.heroChipPressed]}
                                            accessibilityRole="button"
                                            accessibilityLabel={s}
                                        >
                                            <Text style={styles.heroChipText} numberOfLines={1}>{s}</Text>
                                        </Pressable>
                                    ))}
                                </View>
                            )}
                        </View>
                    </ScrollView>
                ) : (
                    // ── Chat view ────────────────────────────────────────────────
                    <>
                        {busy ? (
                            <View style={styles.initLoader}>
                                <ActivityIndicator color={colors.primary} />
                                <Text style={styles.initText}>Setting up your conversation…</Text>
                            </View>
                        ) : (
                            <FlatList
                                ref={listRef}
                                data={renderedMessages}
                                inverted={isInverted}
                                keyExtractor={(item) => item.id}
                                renderItem={renderMessage}
                                contentContainerStyle={[styles.messageList, splitMode && styles.centered]}
                                showsVerticalScrollIndicator={false}
                                // Inverted: visual "scroll up" = approaching the end of
                                // the data, so pagination hangs off onEndReached. The
                                // wizard (non-inverted) keeps its top-of-list trigger.
                                onEndReached={isInverted && hasMore ? loadOlder : undefined}
                                onEndReachedThreshold={0.2}
                                onStartReached={!isInverted && hasMore ? loadOlder : undefined}
                                onStartReachedThreshold={0.2}
                            />
                        )}

                        {!busy && isAITyping && (
                            <View style={[styles.typingRow, splitMode && styles.centered]}>
                                <View style={styles.typingBubble}>
                                    {/* Before the first token: show what the AI is
                                    working on (a tool label pushed by the backend)
                                    if we have one, else the generic "Thinking…". */}
                                    <Text style={styles.typingText}>{statusLabel || "Thinking…"}</Text>
                                </View>
                            </View>
                        )}

                        {/* Tokens are already flowing into the streaming bubble; this
                        slim row makes it obvious the AI hasn't stalled mid-reply. A
                        live status label (e.g. "Designing your visual…") takes over
                        during token-silent tool calls, then reverts to "Generating…". */}
                        {!busy && isStreaming && !!streamingContent && (
                            <View style={[styles.streamingStatus, splitMode && styles.centered]}>
                                <ActivityIndicator size="small" color={colors.primary} />
                                <Text style={styles.streamingStatusText}>{statusLabel || "Generating…"}</Text>
                            </View>
                        )}

                        {!readOnly && focusItems.length > 0 && (
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                style={[styles.focusBar, splitMode && styles.centered]}
                                contentContainerStyle={styles.focusBarContent}
                            >
                                {focusItems.map((item) => (
                                    <View key={item.id} style={styles.focusChip}>
                                        <View style={styles.focusChipAccent} />
                                        <Text style={styles.focusChipText} numberOfLines={1}>
                                            {item.focusText}
                                        </Text>
                                        {onRemoveFocusItem && (
                                            <Pressable
                                                onPress={() => onRemoveFocusItem(item.id)}
                                                style={styles.focusChipClose}
                                            >
                                                <FontAwesomeIcon icon={faXmark} size={10} color={colors.textSecondary} />
                                            </Pressable>
                                        )}
                                    </View>
                                ))}
                            </ScrollView>
                        )}

                        {readOnly ? (
                            // Finalized strategy: history stays readable, but there's
                            // no composer — new turns would change a locked strategy.
                            <View style={[styles.readOnlyFooter, splitMode && styles.centered]}>
                                <FontAwesomeIcon icon={faLock} size={12} color={colors.textSecondary} />
                                <Text style={styles.readOnlyFooterText} numberOfLines={2}>
                                    {readOnlyNote ??
                                        "Chat is read-only — this strategy is finalized. Duplicate it to keep chatting."}
                                </Text>
                            </View>
                        ) : tokensExhausted ? (
                            // Out of monthly AI tokens — keep the user in context with an
                            // inline Upgrade / Add top-up block instead of redirecting.
                            <View style={splitMode ? styles.centered : undefined}>
                                <TokenMeterBlock tokens={tokens} safeBottom={safeBottom} />
                            </View>
                        ) : (
                            composerStack
                        )}
                    </>
                )}
            </KeyboardAvoidingView>

            {/* Full-screen image preview */}
            <Modal visible={!!lightboxUrl} transparent animationType="fade" onRequestClose={() => setLightboxUrl(null)}>
                <Pressable style={styles.lightboxBackdrop} onPress={() => setLightboxUrl(null)}>
                    {lightboxUrl && (
                        <Image source={{ uri: lightboxUrl }} style={styles.lightboxImage} resizeMode="contain" />
                    )}
                    <View style={styles.lightboxClose}>
                        <FontAwesomeIcon icon={faXmark} size={18} color={colors.onPrimary} />
                    </View>
                </Pressable>
            </Modal>
        </View>
    );
};

export default AIChatPanel;

function useStyles(
    colors: ReturnType<typeof Colors>,
    isCompact: boolean,
    safeTop: number,
    safeBottom: number,
    messageAlign: "top" | "bottom",
    /** Height of the floating header, or 0 when the header is a solid bar. */
    headerInset: number
) {
    return useMemo(
        () =>
            StyleSheet.create({
                container: { flex: 1, backgroundColor: colors.card },
                // Desktop two-pane: list column + chat column side by side.
                containerSplit: { flexDirection: "row" },
                // Left conversation list. Separated from the chat by a rightward
                // shadow (panel divider via shadow, not a border — per design rules).
                historyPane: {
                    width: 300,
                    backgroundColor: colors.card,
                    zIndex: 2,
                    shadowColor: "#000",
                    shadowOffset: { width: 6, height: 0 },
                    shadowRadius: 16,
                    shadowOpacity: 0.07,
                    elevation: 8,
                },
                historyPaneHeader: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingLeft: 16,
                    paddingRight: 8,
                    paddingTop: 14,
                    paddingBottom: 6,
                },
                historyPaneTitle: {
                    flex: 1,
                    fontSize: fs(15),
                    fontWeight: "700",
                    color: colors.text,
                    letterSpacing: -0.2,
                },
                fill: { flex: 1 },
                // Constrains the conversation content (messages + composer) to a
                // readable centered column when the chat pane is wide (split layout).
                centered: { width: "100%", maxWidth: CHAT_MAX_WIDTH, alignSelf: "center" },
                // ── Hero empty state ─────────────────────────────────────────
                heroScroll: {
                    flexGrow: 1,
                    justifyContent: "center",
                    alignItems: "center",
                    paddingHorizontal: isCompact ? 14 : 20,
                    paddingVertical: isCompact ? 20 : 32,
                    // Not inverted, so here the top is the top: the greeting
                    // is centred in what is left under the floating header
                    // rather than behind it.
                    ...(headerInset > 0 ? { paddingTop: headerInset + 8 } : {}),
                },
                heroInner: {
                    width: "100%",
                    maxWidth: isCompact ? 440 : 640,
                    alignItems: "center",
                    gap: isCompact ? 11 : 14,
                },
                heroIcon: {
                    width: isCompact ? 48 : 56,
                    height: isCompact ? 48 : 56,
                    borderRadius: isCompact ? 24 : 28,
                    backgroundColor: colors.primary,
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 6 },
                    shadowRadius: 16,
                    shadowOpacity: 0.35,
                    elevation: 6,
                    marginBottom: 2,
                },
                heroTitle: {
                    fontSize: fs(isCompact ? 20 : 26),
                    fontWeight: "700",
                    color: colors.text,
                    textAlign: "center",
                    letterSpacing: -0.4,
                },
                heroSubtitle: {
                    fontSize: fs(14),
                    lineHeight: lh(20),
                    color: colors.textSecondary,
                    textAlign: "center",
                    maxWidth: 480,
                    marginBottom: 6,
                },
                // The shared composer renders full-width inside the hero column.
                heroComposer: { width: "100%" },
                heroChips: {
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "center",
                    gap: 8,
                    marginTop: 2,
                },
                heroChip: {
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    borderRadius: 20,
                    backgroundColor: colors.tag,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 3,
                    shadowOpacity: 0.04,
                    elevation: 1,
                },
                heroChipPressed: { opacity: 0.7 },
                heroChipText: { fontSize: fs(13), fontWeight: "500", color: colors.text },
                panelHeader: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: isCompact ? 8 : 12,
                    // Tighter in a docked panel, where the column is narrow
                    // and every band of padding is taken from the thread.
                    paddingTop: (isCompact ? 7 : 10) + safeTop,
                    paddingBottom: isCompact ? 7 : 10,
                    backgroundColor: colors.card,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                    zIndex: 1,
                },
                // ── Floating chrome ──────────────────────────────────
                // Over the thread, not above it. Transparent and with the
                // bar's shadow off, because a shadow is the one thing that
                // would still draw the band this removes; `zIndex` keeps the
                // controls over the list on web, where absolute children do
                // not stack by order alone.
                panelHeaderFloat: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    zIndex: 5,
                    backgroundColor: "transparent",
                    shadowOpacity: 0,
                    elevation: 0,
                },
                // The title, over moving text, needs something behind it or
                // it is unreadable the moment a message passes under. A pill
                // that hugs its words rather than a bar across the panel —
                // it is a tag now, not a header.
                panelHeaderScrim: {
                    position: "absolute",
                    top: 0,
                    left: 0,
                    right: 0,
                    // Past the header's own height: a gradient that stops
                    // exactly where the controls do has a visible bottom
                    // edge, which is the band again, drawn in a fade.
                    bottom: -14,
                },
                panelHeaderPill: {
                    // ⚠️ flexBasis too, not just flexGrow. The base style is
                    // `flex: 1`, which is grow 1 / shrink 1 / BASIS 0 — turn
                    // the growth off and leave the basis at 0 and the pill
                    // has no width at all to hug its words with. It renders
                    // as a sliver with the title clipped out of existence.
                    flexGrow: 0,
                    flexShrink: 1,
                    flexBasis: "auto",
                    alignSelf: "center",
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.card, 0.9),
                },
                iconBtn: {
                    width: 36,
                    height: 36,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                },
                // Round and tinted when floating, for the same reason as the
                // pill: an icon alone over a paragraph is a smudge.
                iconBtnFloat: {
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.card, 0.9),
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 6,
                    shadowOpacity: 0.07,
                    elevation: 2,
                },
                iconBtnPressed: { backgroundColor: colors.tag },
                // The title and its status line, as one column, so the icon
                // buttons stay centred against both rather than against the
                // title alone.
                panelHeaderText: { flex: 1, minWidth: 0 },
                // Shrinks to nothing before the pill or the icons give up a
                // pixel: on a narrow panel the title and three icons are the
                // content, and the gap between them is not.
                panelHeaderPush: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
                panelHeaderLabel: {
                    fontSize: fs(13),
                    lineHeight: lh(17),
                    fontWeight: "600",
                    color: colors.text,
                },
                panelHeaderSub: {
                    fontSize: fs(10),
                    lineHeight: lh(13),
                    color: colors.textSecondary,
                },
                // Darkened rather than reddened, which is what the studio's
                // own status line did: colors.red is the literal CSS "red",
                // too loud for a line that often says something ordinary
                // like "preparing failed, try again".
                panelHeaderSubBad: { color: colors.text },
                // ── Message list ─────────────────────────────────────────────
                // Wizard mode (top-aligned) explicitly anchors to the top so a
                // single message hugs the top of the panel. Default chat is
                // rendered into an inverted FlatList, so items pile up from
                // the visual bottom on their own — no justifyContent needed.
                messageList: {
                    padding: isCompact ? 12 : 16,
                    gap: 12,
                    flexGrow: 1,
                    ...(messageAlign === "top"
                        ? { justifyContent: "flex-start" as const }
                        : {}),
                    // ⚠️ paddingBOTTOM is the visual TOP here. The default
                    // thread is an inverted FlatList, so its content
                    // container is flipped and the two swap. Reserving the
                    // floating header's height stops the oldest message
                    // coming to rest underneath the controls at the end of a
                    // scroll — it still passes under them on the way, which
                    // is the point of floating it.
                    ...(headerInset > 0
                        ? messageAlign === "top"
                            ? { paddingTop: headerInset + 8 }
                            : { paddingBottom: headerInset + 8 }
                        : {}),
                },
                initLoader: {
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 10,
                    padding: 24,
                },
                initText: { color: colors.textSecondary, fontSize: fs(13) },
                messageRow: {
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                },
                aiRow: { justifyContent: "flex-start" },
                userRow: { justifyContent: "flex-end" },
                messageColumn: { maxWidth: "82%", gap: 6 },
                messageColumnAI: { alignItems: "flex-start" },
                messageColumnUser: { alignItems: "flex-end" },
                bubble: {
                    maxWidth: "100%",
                    borderRadius: 14,
                    paddingHorizontal: isCompact ? 10 : 14,
                    paddingVertical: isCompact ? 8 : 10,
                },
                aiBubble: {
                    backgroundColor: colors.background,
                    borderTopLeftRadius: 4,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 6,
                    shadowOpacity: 0.06,
                    elevation: 2,
                },
                userBubble: {
                    backgroundColor: colors.primary,
                    borderTopRightRadius: 4,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.3,
                    elevation: 3,
                },
                // `isCompact` shrinks the type for the DOCKED desktop panel, which is
                // only ~380pt wide. On a phone the panel is the whole screen, so the
                // shrink buys nothing and just costs legibility — take the full size
                // there and let fs() lift it to messaging-app scale.
                bubbleText: {
                    fontSize: fs(isCompact && !IS_MOBILE_TYPE ? 13 : 14),
                    lineHeight: lh(isCompact && !IS_MOBILE_TYPE ? 19 : 21),
                },
                aiText: { color: colors.text },
                userText: { color: colors.onPrimary },
                // Reference/context attached to a user message (from a focus chip).
                refChip: {
                    flexDirection: "row",
                    overflow: "hidden",
                    borderRadius: 8,
                    backgroundColor: colors.tag,
                    maxWidth: "100%",
                    marginBottom: 4,
                },
                refAccent: { width: 3, backgroundColor: colors.primary },
                refText: {
                    flex: 1,
                    paddingHorizontal: 8,
                    paddingVertical: 5,
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    color: colors.textSecondary,
                    fontStyle: "italic",
                },
                typingRow: {
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                    paddingHorizontal: isCompact ? 12 : 16,
                    paddingBottom: 8,
                },
                typingBubble: {
                    backgroundColor: colors.background,
                    borderRadius: 14,
                    borderTopLeftRadius: 4,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 6,
                    shadowOpacity: 0.06,
                    elevation: 2,
                },
                typingText: { fontSize: fs(13), color: colors.textSecondary, fontStyle: "italic" },
                streamingStatus: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: isCompact ? 12 : 16,
                    paddingBottom: 8,
                },
                streamingStatusText: {
                    fontSize: fs(12),
                    color: colors.textSecondary,
                    fontStyle: "italic",
                },
                // ── Focus chips ──────────────────────────────────────────────
                focusBar: { flexShrink: 0, maxHeight: 44, marginHorizontal: 12, marginBottom: 6 },
                focusBarContent: { gap: 8, alignItems: "center" },
                focusChip: {
                    flexDirection: "row",
                    alignItems: "center",
                    backgroundColor: colors.aliceBlue,
                    borderRadius: 10,
                    overflow: "hidden",
                    maxWidth: 200,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 4,
                    shadowOpacity: 0.06,
                    elevation: 1,
                },
                focusChipAccent: { width: 4, alignSelf: "stretch", backgroundColor: colors.primary },
                focusChipText: {
                    flex: 1,
                    fontSize: fs(12),
                    color: colors.textSecondary,
                    fontStyle: "italic",
                    paddingHorizontal: 8,
                    paddingVertical: 6,
                },
                focusChipClose: { padding: 8 },
                // ── Composer (input + controls) ──────────────────────────────
                modelStripGrow: { flex: 1, minWidth: 0 },
                // Floating bottom bar — holds the composer card. The composer carries
                // its own lift shadow, so the bar itself stays flat (no upward edge line).
                inputArea: {
                    paddingHorizontal: isCompact ? 10 : 14,
                    paddingBottom: (isCompact ? 10 : 14) + safeBottom,
                    paddingTop: 6,
                    backgroundColor: colors.card,
                },
                // Single rounded surface: full-width text on top, controls row below.
                // Card-coloured + lifted so the tag-coloured chip / token track inside
                // it stay legible (tag-on-tag would vanish).
                composer: {
                    backgroundColor: colors.card,
                    borderRadius: 22,
                    paddingHorizontal: 6,
                    paddingTop: 4,
                    paddingBottom: 6,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                },
                input: {
                    minHeight: 40,
                    maxHeight: 140,
                    color: colors.text,
                    paddingHorizontal: 12,
                    paddingTop: 8,
                    paddingBottom: 6,
                    fontSize: fs(15),
                    textAlignVertical: "top",
                    // No blue focus ring on web — the composer surface already
                    // signals the active field.
                    ...Platform.select({ web: { outlineStyle: "none" } as any }),
                },
                composerControls: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: 2,
                },
                sendBtn: {
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: colors.primary,
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.35,
                    elevation: 4,
                },
                sendBtnPressed: { opacity: 0.75 },
                sendBtnDisabled: { opacity: 0.4, shadowOpacity: 0, elevation: 0 },
                // ── Attach button + pending image chips ──────────────────────
                // A video chip: the same square as a photo's, tinted, with a
                // film mark in it.
                attachVideo: {
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.tag,
                },
                attachBtn: {
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: "transparent",
                    alignItems: "center",
                    justifyContent: "center",
                },
                attachBtnPressed: { backgroundColor: colors.tag },
                attachBar: { flexShrink: 0, maxHeight: 76, marginHorizontal: 12, marginBottom: 6 },
                attachBarContent: { gap: 8, alignItems: "center", paddingVertical: 4 },
                attachChip: {
                    width: 60,
                    height: 60,
                    borderRadius: 10,
                    overflow: "hidden",
                    backgroundColor: colors.tag,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 4,
                    shadowOpacity: 0.06,
                    elevation: 1,
                },
                attachThumb: { width: "100%", height: "100%" },
                attachOverlay: {
                    ...StyleSheet.absoluteFillObject,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.backdropStrong,
                },
                attachFailedText: { color: colors.onPrimary, fontWeight: "800", fontSize: fs(16) },
                attachRemove: {
                    position: "absolute",
                    top: 3,
                    right: 3,
                    width: 18,
                    height: 18,
                    borderRadius: 9,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.backdropStrong,
                },
                // ── Message image thumbnails + lightbox ──────────────────────
                imageGrid: {
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: 6,
                    maxWidth: "100%",
                },
                imageGridAI: { justifyContent: "flex-start" },
                imageGridUser: { justifyContent: "flex-end" },
                imageThumb: {
                    width: 132,
                    height: 132,
                    borderRadius: 12,
                    overflow: "hidden",
                    backgroundColor: colors.tag,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 6,
                    shadowOpacity: 0.08,
                    elevation: 2,
                },
                imageThumbImg: { width: "100%", height: "100%" },
                lightboxBackdrop: {
                    flex: 1,
                    backgroundColor: colors.backdropStrong,
                    alignItems: "center",
                    justifyContent: "center",
                },
                lightboxImage: { width: "92%", height: "80%" },
                lightboxClose: {
                    position: "absolute",
                    top: 50,
                    right: 24,
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.backdropStrong,
                },
                // ── Read-only footer (finalized strategy) ────────────────────
                readOnlyFooter: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingHorizontal: isCompact ? 12 : 16,
                    paddingTop: 10,
                    paddingBottom: (isCompact ? 12 : 16) + safeBottom,
                    backgroundColor: colors.card,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: -4 },
                    shadowRadius: 8,
                    shadowOpacity: 0.05,
                    elevation: 4,
                },
                readOnlyFooterText: {
                    flex: 1,
                    fontSize: fs(12.5),
                    fontWeight: "600",
                    color: colors.textSecondary,
                    lineHeight: lh(17),
                },
            }),
        [colors, isCompact, safeTop, safeBottom, messageAlign, headerInset]
    );
}
