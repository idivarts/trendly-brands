import StudioBriefPanel from "@/components/designs/StudioBriefPanel";
import AIChatPanel from "@/components/shared/AIChatPanel";
import { AiContextChip } from "@/components/shared/AiContextChip";
import { contextLabel } from "@/utils/ai-context/parse";
import { useDesignAiContext } from "@/hooks/use-design-ai-context";
import StudioSidePanel from "@/components/designs/StudioSidePanel";
import type { DesignRevision } from "@/components/designs/revisions";
import type { ElementEdit } from "@/components/designs/inspector-edit";
import type { DesignAsset, MediaPlacement, SceneOperation } from "@/components/designs/StudioSidePanel";
import type { CaptionTrack } from "@/components/designs/caption-tracks";
import AssetPreviewModal from "@/shared-uis/components/carousel/asset-preview-modal";
import { Audio } from "expo-av";
import { VOICE_PENDING, lineEdit, type ScriptLine } from "@/components/designs/script-lines";
import StudioStage from "@/components/designs/StudioStage";
import StudioTimeline from "@/components/designs/StudioTimeline";
import TimelineAddBar, { type TimelineAddTarget } from "@/components/designs/TimelineAddBar";
import PaneDivider from "@/components/designs/PaneDivider";
import {
    DEFAULT_LAYOUT,
    LEFT_MIN,
    RIGHT_MIN,
    clampPaneWidth,
    fitPanes,
    type StudioLayout,
} from "@/components/designs/studio-panes";
import { DesignCheckedOutBanner } from "@/components/designs/DesignCheckedOutBanner";
import CutChips from "@/components/designs/CutChips";
import CutOfferModal from "@/components/designs/CutOfferModal";
import CutStage from "@/components/designs/CutStage";
import {
    MASTER_CUT_KEY,
    activeCutChip,
    cutChips,
    cutsWorthShowing,
    missingCutPlans,
    shouldAskAboutCuts,
} from "@/components/designs/design-cuts";
import { useDesignCuts } from "@/components/designs/use-design-cuts";
import { loadLayout, saveLayout } from "@/components/designs/studio-panes-store";
import { type Window as ClipWindow } from "@/components/designs/timeline-drag";
import {
    designAspect,
    designKindLabel,
    designStatus,
    checkedOutLine,
    hasBeenSeen,
    isCheckedOut,
    isAuthoring,
    isPreviewing,
    isRendering,
    resolveDesignGate,
    resolveExportGate,
    designExportIsFree,
    type DesignStatusFields,
} from "@/components/designs/design-status";
import {
    checkNotice,
    type DesignCheckFields,
} from "@/components/designs/design-warnings";
import {
    sceneAt,
    timelineDurationMs,
    timelineTracks,
    type DesignClip,
    type DesignScene,
} from "@/components/designs/studio-layout";
import { useSidebarCollapsed } from "@/components/drawer-layout/sidebar-collapsed-context";
import PageHeader from "@/components/ui/page-header";
import { fs, lh } from "@/constants/Typography";
import { useBrandContext } from "@/contexts/brand-context.provider";
import { useBreakpoints } from "@/hooks";
import { formatTokens, useEntitlements } from "@/hooks/use-entitlements";
import AppLayout from "@/layouts/app-layout";
import { HttpError, HttpWrapper } from "@/shared-libs/utils/http-wrapper";
import Toaster from "@/shared-uis/components/toaster/Toaster";
import Colors from "@/shared-uis/constants/Colors";
import { withAlpha } from "@/utils/color";
import { useTheme } from "@react-navigation/native";
import { selectionLabel, type Selection } from "@/components/designs/selection";
import {
    PendingOp,
    PendingOpInput,
    applyPending,
    retireSettled,
} from "@/components/designs/optimistic-timeline";
import { designNameFromText, isPlaceholderName } from "@/components/designs/design-naming";
import LoadingStripe from "@/components/designs/LoadingStripe";
import type { Focus } from "@/types/focus";
import type { IDesignExport } from "@/shared-libs/firestore/trendly-pro/models/design-v3";
import { router, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from "react-native";

/**
 * Design Studio — one design, as an editor.
 *
 * Three panes over a timeline, which is the shape of the Hyperframes editor
 * this studio renders through. Matching it is not imitation for its own sake:
 * a design here IS a Hyperframes project, and a user who has seen one should
 * recognise the other.
 *
 *   ┌──────────┬─────────────────────┬──────────┐
 *   │  brief   │        stage        │  layers  │
 *   │ + actions│     + transport     │ + media  │
 *   ├──────────┴─────────────────────┴──────────┤
 *   │                timeline                   │
 *   └───────────────────────────────────────────┘
 *
 * ── One clock ─────────────────────────────────────────────────────────────
 * The playhead is a single position over the whole film, and everything else
 * is derived from it: the frame on the stage, the clip highlighted on the
 * timeline, the scene named in the layer tree. When a render exists the VIDEO
 * owns that clock and reports back, because two clocks that can disagree is
 * how you get a picture showing one scene while the timeline points at
 * another.
 *
 * ── The stage shows the film itself wherever it can ───────────────────────
 * Hyperframes' own player scrubs the real composition, so that is what the
 * stage mounts when a design has been prepared: an iframe on the web, a
 * WebView on a phone (Phase 17b — the player's own bridge used to refuse to
 * install without a parent frame, which is why a phone used to get stills).
 * Without a preview an unrendered design scrubs its PREVIEW FRAMES and a
 * rendered one plays its file. All three drive the same transport, because
 * which artefact is behind the picture is our problem rather than the
 * user's.
 *
 * ── Why this polls ────────────────────────────────────────────────────────
 * Authoring, previewing and rendering all outlive the request that starts
 * them — that is why they are queued — so their state lives on the design
 * document and the app reads it back. That is what lets the work survive a
 * reload or a locked phone.
 */

/** A design as the detail endpoint returns it. */
interface Design extends DesignStatusFields, DesignCheckFields {
    id: string;
    name: string;
    contentId?: string;
    posterUrl?: string;
    previewUrl?: string;
    brief?: string;
    scenes?: DesignScene[];
    /** Every timed thing in the film, each on its row — the timeline. */
    clips?: DesignClip[];
    /** Every version this film has been — see components/designs/revisions. */
    revisions?: DesignRevision[];
    /**
     * Every file this design has produced, each tagged with the cut that made
     * it. Read here rather than from the cuts endpoint, which reports how MANY
     * files a cut has and not where they are.
     */
    exports?: IDesignExport[];
}

const POLL_MS = 5000;

/**
 * How long an unconfirmed timeline edit may stay on screen.
 *
 * It is a BACKSTOP, not a timeout: an edit normally disappears the moment
 * the reload agrees with it, well inside a second. This only catches the
 * case where the server stored something DIFFERENT from what was asked —
 * a drag clamped into a legal window, say — which succeeds, never agrees,
 * and would otherwise leave the clip marked pending until the screen closed.
 */
const OPTIMISTIC_BACKSTOP_MS = 8000;

/** A stable empty array, so `applyPending` can return its input unchanged. */
const EMPTY_CLIPS: DesignClip[] = [];

/** Which pane a phone is showing, since three columns do not fit one. */
type MobilePane = "brief" | "stage" | "layers";

const DesignDetail = () => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    const styles = useStyles(colors);
    const { selectedBrand } = useBrandContext();
    const brandId = selectedBrand?.id;

    /*
     * What the studio chat is told about this film and the post it is for.
     *
     * Read from the backend rather than assembled from `design` below, which
     * this screen already holds: the panel's whole value is that it shows
     * what the MODEL got, and a copy built here would quietly diverge the
     * first time the system prompt changed. See use-design-ai-context.ts.
     */
    const { designId } = useLocalSearchParams<{ designId: string }>();
    const { context: aiContext } = useDesignAiContext(brandId, designId);

    const { tokens } = useEntitlements();

    const [design, setDesign] = useState<Design | null>(null);
    const [brief, setBrief] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [gate, setGate] = useState<string | null>(null);
    // Why the last inspector edit was refused, shown beside the controls.
    const [editError, setEditError] = useState<string | null>(null);
    /**
     * Whether the gate's notes are open.
     *
     * Closed to start, and NOT keyed to the design: a user who opens the notes
     * on one film has said they want to read these notes, not that film's in
     * particular, and re-closing them on every poll of a screen that refetches
     * every five seconds would shut the panel under their eyes.
     */
    const [notesOpen, setNotesOpen] = useState(false);
    // The film as words. Fetched beside the design rather than carried on
    // it: it is derived from the project, and a copy on the document would
    // be a second thing to keep in step with the film.
    const [script, setScript] = useState<ScriptLine[]>([]);
    // What the project directory holds. Read beside the script, and for
    // the same reason: it is a fact about the files, not about the
    // document, so the design cannot carry it.
    const [assets, setAssets] = useState<DesignAsset[]>([]);
    const [captions, setCaptions] = useState<CaptionTrack[]>([]);
    // What the preview modal is showing. Pictures and video go through
    // the same modal the rest of the app uses; sound does not, because a
    // full-screen black rectangle is not a preview of a wav.
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [previewIsVideo, setPreviewIsVideo] = useState(false);
    const [playingAsset, setPlayingAsset] = useState<string | null>(null);
    const sound = useRef<Audio.Sound | null>(null);
    const [positionMs, setPositionMs] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [loop, setLoop] = useState(true);
    const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
    // What the user clicked inside the player. Owned here because three
    // panels read it — the scene tree highlights its scene, the inspector
    // shows it, and from Phase 14 the AI panel scopes an edit to it.
    const [selection, setSelection] = useState<Selection | null>(null);
    /** A clip picked on the timeline that is not a scene — a voiceover, a
     *  music track, a photograph. Highlighted there and nowhere else. */
    const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
    /** Where "put something here" is pointing, or null when it is closed. */
    const [addAt, setAddAt] = useState<TimelineAddTarget | null>(null);

    // ── How the studio is laid out, per viewer ───────────────────────────
    // Panel widths and whether the timeline is showing. Remembered on this
    // device because it is about the screen someone is sitting at rather
    // than about the film, and read asynchronously — the studio opens on
    // the defaults and settles into the remembered layout a frame later,
    // which is far better than holding the whole screen on a storage read.
    const [layout, setLayout] = useState<StudioLayout>(DEFAULT_LAYOUT);
    useEffect(() => {
        let alive = true;
        void loadLayout().then((l) => {
            if (alive) setLayout(l);
        });
        return () => {
            alive = false;
        };
    }, []);
    const [pane, setPane] = useState<MobilePane>("stage");
    // Watching the live composition rather than the rendered file. On every
    // platform since Phase 17b: the player is 776 KB of JavaScript behind an
    // iframe on the web and a WebView on a phone, and both speak the same
    // bridge (components/designs/player-bridge.ts).
    const [live, setLive] = useState(false);

    // ── Which cut the canvas is on ───────────────────────────────────────
    // "" is the master, which is what every design has and most designs only
    // ever have. Held here rather than in the chip row because the stage, the
    // Export prompt and the strips below all read it.
    const [activeCutKey, setActiveCutKey] = useState<string>(MASTER_CUT_KEY);
    /** Whether the Export prompt (§7.5) is open. */
    const [cutOfferOpen, setCutOfferOpen] = useState(false);

    // The stored brief is seeded ONCE, and never over text the user has
    // already typed: re-seeding on a poll would clobber their edits
    // mid-render, and seeding at all would clobber them if the first GET
    // lands while they are typing into what rendered as an empty box.
    const briefSeeded = useRef(false);
    const briefRef = useRef("");

    // ── Give the editor the width ─────────────────────────────────────────
    // Three panes and a timeline need room, and the expanded rail costs 280px
    // of it. Collapsed on arrival, and the user's own setting is PUT BACK on
    // the way out — quietly keeping a sidebar closed because they once opened
    // a design would be us deciding something that is theirs to decide.
    //
    // Desktop only: on a phone the rail is an overlay, so there is nothing to
    // reclaim and collapsing it would just change state behind their back.
    const { isCollapsed, setCollapsed } = useSidebarCollapsed();
    const collapsedOnArrival = useRef(isCollapsed);
    useEffect(() => {
        if (!xl) return;
        collapsedOnArrival.current = isCollapsed;
        setCollapsed(true);
        return () => setCollapsed(collapsedOnArrival.current);
        // Deliberately once per visit: re-running when `isCollapsed` changes
        // would fight the user if they expanded the rail while reading, and
        // would overwrite the state we are holding for them.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [xl]);

    const load = useCallback(async () => {
        if (!brandId || !designId) return;
        try {
            const res = await HttpWrapper.fetch(`/api/design/brands/${brandId}/designs/${designId}`, {
                method: "GET",
            });
            const data = await res.json();
            if (data?.design) {
                const next = data.design as Design;
                setDesign(next);
                if (!briefSeeded.current && next.brief && !briefRef.current) {
                    briefSeeded.current = true;
                    briefRef.current = next.brief;
                    setBrief(next.brief);
                }
            }
        } catch {
            /* A failed poll is not worth a toast; the next one usually works. */
        } finally {
            // ⚠️ In `finally`, so a FAILED first read also ends the loading
            // state. Otherwise a design that cannot be fetched shows the
            // loading bar for ever, which says "nearly there" about
            // something that is never arriving.
            setLoadedOnce(true);
        }
    }, [brandId, designId]);

    useEffect(() => {
        load();
    }, [load]);

    // Re-read whenever the film changes — projectPrefix moves on every
    // revision, so this follows an edit from any of the panels, including
    // one made in another tab.
    const projectPrefix = design?.projectPrefix;
    useEffect(() => {
        if (!brandId || !designId || !projectPrefix) return;
        let cancelled = false;
        (async () => {
            try {
                const res = await HttpWrapper.fetch(
                    `/api/design/brands/${brandId}/designs/${designId}/script`,
                    { method: "GET" }
                );
                const data = await res.json();
                if (!cancelled && Array.isArray(data?.lines)) setScript(data.lines as ScriptLine[]);
                if (!cancelled && Array.isArray(data?.captions)) {
                    setCaptions(data.captions as CaptionTrack[]);
                }

                const assetRes = await HttpWrapper.fetch(
                    `/api/design/brands/${brandId}/designs/${designId}/assets`,
                    { method: "GET" }
                );
                const assetData = await assetRes.json();
                if (!cancelled && Array.isArray(assetData?.assets)) {
                    setAssets(assetData.assets as DesignAsset[]);
                }
            } catch {
                /* The script is a view of the film; a failed read leaves
                   the last one on screen rather than emptying the panel. */
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [brandId, designId, projectPrefix]);

    // ── The chip row ─────────────────────────────────────────────────────
    // Its own read, keyed to the revision on screen: a cut's state is DERIVED
    // from the prefix its film was rendered from, so an edit is exactly what
    // turns a "rendered" chip into a "rendered, then edited" one. See
    // components/designs/use-design-cuts.ts.
    const {
        cuts: cutsAnswer,
        creating: creatingCuts,
        reload: reloadCuts,
        createCuts,
    } = useDesignCuts(brandId, designId, projectPrefix);

    const chips = useMemo(() => cutChips(cutsAnswer), [cutsAnswer]);
    const activeCut = useMemo(() => activeCutChip(chips, activeCutKey), [chips, activeCutKey]);
    // A cut dropped from the desktop while this screen had it open leaves the
    // selection pointing at nothing. activeCutChip already falls back to the
    // master for DRAWING; this puts the state back in step so the chip row
    // highlights what the stage is actually showing.
    useEffect(() => {
        if (activeCutKey !== MASTER_CUT_KEY && activeCut.key !== activeCutKey) {
            setActiveCutKey(MASTER_CUT_KEY);
        }
    }, [activeCut.key, activeCutKey]);

    // A render outlives the request that starts it, and a cut's film lands on
    // the design document minutes later — so the row is re-read while one is in
    // flight, exactly as the design itself is. Without this a chip said
    // "Rendering" until the screen was closed and reopened.
    const anyCutRendering = useMemo(() => chips.some((c) => c.state === "rendering"), [chips]);
    useEffect(() => {
        if (!anyCutRendering) return;
        const t = setInterval(() => void reloadCuts(), POLL_MS);
        return () => clearInterval(t);
    }, [anyCutRendering, reloadCuts]);

    // A token gate the backend set has to be able to lift, or one 402 hides
    // the buttons for as long as the screen is open.
    useEffect(() => {
        if (gate === "tokens_exhausted" && tokens.state !== "exhausted" && tokens.total > 0) {
            setGate(null);
        }
    }, [gate, tokens.state, tokens.total]);

    useEffect(() => {
        if (!isAuthoring(design) && !isRendering(design) && !isPreviewing(design)) return;
        const t = setInterval(load, POLL_MS);
        return () => clearInterval(t);
    }, [design, load]);

    // ── Edits the user has made and the server has not confirmed ─────────
    // See components/designs/optimistic-timeline.ts for why this exists at
    // all. In short: act() posts, awaits, reloads — and for that whole round
    // trip the timeline drew the PREVIOUS state, so a drag snapped back and
    // then, a second later, moved. The only available reading was that the
    // drag had failed.
    // ── Has the first read landed? ───────────────────────────────────────
    // There was no loading state on this screen at all: `design` was simply
    // undefined until the fetch resolved, so an empty player, an empty
    // timeline and an empty layer tree were indistinguishable from a design
    // that genuinely had nothing in it. People waited without knowing they
    // were waiting, or concluded the film had been lost.
    //
    // Deliberately NOT a blocking overlay. The brief box is usable before
    // the film arrives, and covering a screen that is already readable to
    // report a read that usually takes under a second is worse than the
    // silence it replaces.
    const [loadedOnce, setLoadedOnce] = useState(false);

    const [pendingOps, setPendingOps] = useState<PendingOp[]>([]);
    // Monotonic, so two edits to the same clip are two ops. Retiring the
    // first must not retire the second.
    const nextOpId = useRef(1);

    /**
     * Draw the edit now; keep it until the server's own answer agrees, or
     * take it back visibly if it never does.
     *
     * ⚠️ The op is NOT retired when the request resolves. act() reloads
     * after the POST, so there is a window where the call has succeeded and
     * the clips in hand are still the old ones — dropping the op there is
     * the same flicker in a smaller form. It is retired by the effect below,
     * on the reload that agrees with it.
     */
    const optimistically = useCallback(
        async (op: PendingOpInput, run: () => Promise<boolean | undefined>) => {
            const id = nextOpId.current++;
            setPendingOps((ops) => [...ops, { ...op, id }]);
            const drop = () => setPendingOps((ops) => ops.filter((o) => o.id !== id));
            // A backend that CLAMPS the window into a legal one disagrees
            // with the optimistic position for ever, and the clip would sit
            // marked pending until the screen was closed. The timer is the
            // backstop: whatever happened, the server's own answer is what
            // is on screen a few seconds later.
            // ⚠️ NOT cleared when the request succeeds, which is the whole
            // point of it. A clamp succeeds — 200, stored, different — so
            // clearing the timer on success would disarm the backstop in
            // precisely the case it exists for and leave the clip pending
            // until the screen closed. It is cleared only when the op has
            // already been dropped; otherwise it outlives the request and
            // `drop` is harmless once the retire effect has removed the op.
            const backstop = setTimeout(drop, OPTIMISTIC_BACKSTOP_MS);
            try {
                const ok = await run();
                if (!ok) {
                    drop();
                    clearTimeout(backstop);
                }
                return ok;
            } catch {
                drop();
                clearTimeout(backstop);
                return false;
            }
        },
        []
    );

    const act = useCallback(
        async (
            path: string,
            body: Record<string, unknown> | undefined,
            onOk: (data: Record<string, unknown>) => void,
            failTitle: string,
            // When a caller can show the reason in context — the inspector
            // can, beside the control that caused it — it takes the message
            // instead of a toast the user dismisses and then has a panel
            // showing a value that is not in the film.
            onFail?: (message: string) => void
        ) => {
            // Refused, not queued: the caller is told so it can keep its
            // own state honest. The inspector needs that — a change it
            // thinks landed and did not would never be sent again.
            if (!brandId || !designId || submitting) return false;
            setSubmitting(true);
            try {
                const res = await HttpWrapper.fetch(
                    `/api/design/brands/${brandId}/designs/${designId}/${path}`,
                    {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(body ?? {}),
                    }
                );
                onOk((await res.json()) ?? {});
                setGate(null);
                await load();
                return true;
            } catch (err: unknown) {
                // 402 is a wall, not a failure: the design is fine, the
                // wallet is empty, and retrying unchanged would fail again.
                // So the buttons are replaced with the reason rather than a
                // toast the user can dismiss and press again.
                if (err instanceof HttpError && err.status === 402) {
                    setGate(err.data?.reason === "tokens_exhausted" ? "tokens_exhausted" : "plan_locked");
                } else if (onFail) {
                    const data = err instanceof HttpError ? err.data : undefined;
                    onFail(
                        (typeof data?.message === "string" && data.message) ||
                            (typeof data?.error === "string" && data.error) ||
                            "That change could not be applied."
                    );
                } else {
                    Toaster.error(failTitle, "Please try again.");
                }
                return false;
            } finally {
                setSubmitting(false);
            }
        },
        [brandId, designId, submitting, load]
    );

    // ── Going back ───────────────────────────────────────────────────────
    // The player and the stage both read what the document says, and `act`
    // reloads it, so putting the pointer back is the whole of this: the
    // next poll brings the restored film, its scenes and its player URL.
    //
    // No confirmation step. A restore is itself recorded as a revision, so
    // the thing it would be protecting against — losing the version you are
    // on — cannot happen; the version you left is the top of the list.
    const restore = useCallback(
        (n: number) =>
            act(
                `revisions/${n}/restore`,
                undefined,
                () => Toaster.success("Put back", `This film is version ${n} again.`),
                "Couldn't restore that version"
            ),
        [act]
    );

    // ── An inspector edit ────────────────────────────────────────────────
    // No model, no job, no charge: the answer carries the new player URL,
    // and `act` reloads the document, so the film on screen becomes the
    // edited one. A refusal is shown IN the panel rather than as a toast —
    // "that change would break the film" is about the control the user is
    // holding, and a toast they can dismiss would leave them with a panel
    // showing a value that is not in the film.
    const editElement = useCallback(
        (edit: ElementEdit) => {
            setEditError(null);
            return act(
                "element",
                edit as unknown as Record<string, unknown>,
                () => {},
                "Couldn't apply that change",
                setEditError
            );
        },
        [act]
    );

    // ── The scoped AI edit is gone from this screen ──────────────────────
    // It posted to element/ai, which changes ONE element and refuses any
    // answer that is not a replacement for it — narrower and cheaper than
    // a whole-project rewrite, which is why the box above the thread
    // survived Phase 20. But the thread carries the selection as a focus
    // chip, so both boxes asked the same question of the same element and
    // the user had to decide which. The endpoint stays; nothing on this
    // screen calls it, and a tool can reach for it later.

    // ── Renaming ─────────────────────────────────────────────────────────
    // Its own call rather than act(), which POSTs to a sub-path and always
    // reloads: a rename is a PATCH on the design itself, and the name is
    // put on screen immediately because the user just typed it. The reload
    // that follows is what makes a refused rename visible — the old name
    // comes back rather than the screen keeping one the server rejected.
    const rename = useCallback(
        async (next: string) => {
            if (!brandId || !designId) return;
            setDesign((d) => (d ? { ...d, name: next } : d));
            try {
                await HttpWrapper.fetch(`/api/design/brands/${brandId}/designs/${designId}`, {
                    method: "PATCH",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ name: next }),
                });
            } catch {
                Toaster.error("Couldn't rename this design", "Please try again.");
            }
            await load();
        },
        [brandId, designId, load]
    );

    // ── The film's shape ─────────────────────────────────────────────────
    // Retime, reorder, duplicate, add, delete. No model and no charge; the
    // backend ripples the scenes after the one that moved and recomputes
    // the film's length, which is what a render is priced from.
    const changeScenes = useCallback(
        (op: SceneOperation) =>
            act(
                "structure",
                op as unknown as Record<string, unknown>,
                () => {},
                "Couldn't change the scenes",
                (message) => Toaster.error("Couldn't change the scenes", message)
            ),
        [act]
    );

    // ── One clip, moved or trimmed ───────────────────────────────────────
    // A different endpoint shape from a scene op and deliberately so: a
    // scene op relays the film around the scene that moved, and a clip op
    // moves exactly one element. Dragging the music must not relay the
    // scenes.
    //
    // The backend may MOVE the element out of the scene that held it, when
    // the new window escapes that scene's — otherwise the clip would be
    // clipped and silently absent from a film that still renders. Nothing
    // to say here: `act` reloads the document either way.
    const retimeClip = useCallback(
        (clip: { elementId: string }, window: ClipWindow) =>
            optimistically(
                {
                    kind: "retime",
                    elementId: clip.elementId,
                    startMs: window.startMs,
                    durationMs: window.durationMs,
                },
                () =>
                    act(
                        "structure",
                        {
                            op: "clip-retime",
                            clipId: clip.elementId,
                            startMs: window.startMs,
                            durationMs: window.durationMs,
                        },
                        () => {},
                        "Couldn't move that",
                        (message) => Toaster.error("Couldn't move that", message)
                    )
            ),
        [act, optimistically]
    );

    const deleteClip = useCallback(
        (clip: { elementId: string; label?: string }) =>
            optimistically({ kind: "delete", elementId: clip.elementId }, () =>
                act(
                    "structure",
                    { op: "clip-delete", clipId: clip.elementId },
                    () => {
                        setSelectedClipId(null);
                        Toaster.success(
                            "Removed",
                            `${clip.label || clip.elementId} is out of the film.`
                        );
                    },
                    "Couldn't remove that",
                    (message) => Toaster.error("Couldn't remove that", message)
                )
            ),
        [act, optimistically]
    );

    // ── Putting something at a moment ────────────────────────────────────
    // The same endpoint the media panel uses, with a moment and a row
    // instead of a scene — so the backend puts it at the film's own level
    // rather than inside a scene that may end before it.
    const addAtMoment = useCallback(
        (body: Record<string, unknown>) => {
            if (!addAt) return;
            return act(
                "media",
                { ...body, startMs: addAt.atMs, trackIndex: addAt.trackIndex },
                (data) => {
                    setAddAt(null);
                    if (data?.pending) {
                        Toaster.success(
                            "Asked for",
                            "It will be fetched the next time this film is previewed or rendered."
                        );
                    }
                },
                "Couldn't add that",
                (message) => Toaster.error("Couldn't add that", message)
            );
        },
        [act, addAt]
    );

    // ── A rewritten line ─────────────────────────────────────────────────
    // Through the same endpoint the inspector uses. A voiceover is the
    // exception that proves the rule: it writes the words to SAY rather
    // than the words to show, and the film does not say them until the
    // next preview or render — so the panel says so rather than letting
    // someone believe the film already changed.
    const editLine = useCallback(
        (line: ScriptLine, next: string) =>
            act(
                "element",
                lineEdit(line, next),
                () => {
                    if (line.kind === "voice") Toaster.success("Line saved", VOICE_PENDING);
                },
                "Couldn't change that line",
                (message) => Toaster.error("Couldn't change that line", message)
            ),
        [act]
    );

    // ── Media, placed by hand ────────────────────────────────────────────
    // A file the project already holds goes on immediately. Anything new
    // is a declaration the next preview or render fetches, which is what
    // `pending` in the answer means — said out loud, because the film
    // does not have the photograph yet.
    const addMedia = useCallback(
        (place: MediaPlacement) =>
            act(
                "media",
                place as unknown as Record<string, unknown>,
                (data) => {
                    if (data?.pending) {
                        Toaster.success(
                            "Asked for",
                            "It will be fetched the next time this film is previewed or rendered."
                        );
                    }
                },
                "Couldn't add that",
                (message) => Toaster.error("Couldn't add that", message)
            ),
        [act]
    );

    // ── Opening one of the film's own files ──────────────────────────────
    // A picture or a clip goes to the shared asset preview modal. A sound
    // plays in place: one at a time, and pressing the one that is playing
    // stops it, because two voiceovers over each other is not a preview
    // of either.
    const openAsset = useCallback(async (a: DesignAsset) => {
        if (!a.url) return;
        if (a.kind === "audio") {
            try {
                if (sound.current) {
                    await sound.current.unloadAsync();
                    sound.current = null;
                }
                if (playingAsset === a.path) {
                    setPlayingAsset(null);
                    return;
                }
                const { sound: s } = await Audio.Sound.createAsync({ uri: a.url }, { shouldPlay: true });
                sound.current = s;
                setPlayingAsset(a.path);
                s.setOnPlaybackStatusUpdate((st) => {
                    if ("didJustFinish" in st && st.didJustFinish) setPlayingAsset(null);
                });
            } catch {
                Toaster.error("Couldn't play that", "The file may still be uploading.");
                setPlayingAsset(null);
            }
            return;
        }
        setPreviewIsVideo(a.kind === "video");
        setPreviewUrl(a.url);
    }, [playingAsset]);

    // A sound left playing after the screen closes would follow the user
    // to the next page.
    useEffect(
        () => () => {
            sound.current?.unloadAsync().catch(() => {});
            sound.current = null;
        },
        []
    );

    // ── The first prompt names the film ──────────────────────────────────
    // The studio's list is brand-wide, so a column of "Untitled design"
    // rows cannot be used to find anything. The first thing the user types
    // is the best name available, and they have just typed it.
    //
    // Only while the name is still one the SYSTEM chose — never over a name
    // a person typed — and fired alongside the job rather than after it, so
    // the row reads correctly the moment they leave the screen, which they
    // are told they can do.
    //
    // ⚠️ Called from BOTH the chat composer and author(), because the empty
    // studio never shows the "Write with AI" button that calls author() —
    // StudioBriefPanel renders it only while the thread is hidden, and on an
    // empty design the thread IS the first prompt. Hooked to author() alone
    // this did nothing at all on the one route a user actually takes, which
    // is how it reached dev before being caught.
    //
    // ⚠️ `loadedOnce` is load-bearing, not belt-and-braces.
    // isPlaceholderName(undefined) is TRUE — correctly, since a design with
    // no name is unnamed — and `design` is undefined until the first read
    // lands. The composer is deliberately usable before then (that is the
    // whole point of the non-blocking stripe), so without this a user who
    // types while the film is still arriving would have a design they HAD
    // named renamed out from under them.
    const nameFromPrompt = useCallback(
        (text: string) => {
            if (!loadedOnce || !isPlaceholderName(design?.name)) return;
            const named = designNameFromText(text, "");
            if (named) rename(named);
        },
        [loadedOnce, design?.name, rename]
    );

    const author = useCallback(() => {
        const text = brief.trim();
        if (!text) {
            Toaster.error("Tell it what to make", "Describe the film in a sentence or two.");
            return;
        }
        nameFromPrompt(text);
        return act(
            "author",
            { brief: text },
            () => Toaster.success("Writing your design", "You can leave this page — we'll finish it."),
            "Couldn't start writing"
        );
    }, [brief, act, nameFromPrompt]);

    const preview = useCallback(
        () => act("preview", undefined, () => undefined, "Couldn't start the preview"),
        [act]
    );

    const render = useCallback(
        () =>
            act(
                "render",
                { quality: "delivery" },
                (data) => {
                    if (data?.status === "done") {
                        Toaster.success("Already rendered", "This design is up to date.");
                    } else if (typeof data?.refunded === "number" && data.refunded > 0) {
                        // A balance that dropped for nothing and quietly
                        // recovered is indistinguishable from one never
                        // charged. The person who watched it drop is the one
                        // who needs telling it was put right.
                        Toaster.success(
                            `${formatTokens(data.refunded)} tokens returned`,
                            "The attempt that failed has been refunded. Rendering again now."
                        );
                    } else if (data?.cost === 0) {
                        // ⚠️ The AUTHORITATIVE figure, and the only one worth
                        // repeating: the endpoint answers with what it charged.
                        // Said out loud because a user watching their balance
                        // after an export has no other way to learn that this
                        // one did not touch it.
                        Toaster.success(
                            "Exporting — this one is free",
                            "A photo is a screenshot, not a render, so it costs nothing."
                        );
                    } else {
                        Toaster.success("Rendering your design", "You can leave this page — we'll finish it.");
                    }
                    // The master chip's state is the design's own render
                    // lifecycle, so the row has just changed.
                    void reloadCuts();
                },
                "Couldn't start the render"
            ),
        [act, reloadCuts]
    );

    // ── Export asks before it renders ────────────────────────────────────
    // On a design with a linked post, several destinations and no cuts, the
    // press opens the prompt instead of starting a render (§7.5, settled).
    // Everything else — a standalone design, a single-platform post, a design
    // whose cuts already exist — renders exactly as it did before, which is
    // what keeps "no design ever gains a cut without someone pressing for it"
    // true from this surface as well.
    // ⚠️ AND a film to cut. The backend's offer is a function of the design and
    // its post — it does not look at whether anything has been written — so on
    // a design created from a three-platform post and not yet authored it says
    // yes, and accepting would write cut documents pointing at files that do
    // not exist. The Render button is already absent until there is a film;
    // this holds the offer to the same rule.
    const askAboutCuts = shouldAskAboutCuts(cutsAnswer) && !!design?.projectPrefix;
    /** What accepting would create — named on the chip and in the prompt. */
    const cutsToCreate = useMemo(() => missingCutPlans(cutsAnswer), [cutsAnswer]);
    const exportPress = useCallback(() => {
        if (askAboutCuts) {
            setCutOfferOpen(true);
            return;
        }
        return render();
    }, [askAboutCuts, render]);

    /**
     * Create one cut per platform. RENDERS NOTHING.
     *
     * The prompt closes on success and the row fills, which is the review the
     * two actions are kept apart for. On a second press the backend creates
     * nothing and says so with an empty `created` — not an error, and not
     * worth reporting as one.
     */
    const acceptCutOffer = useCallback(async () => {
        const created = await createCuts();
        if (created === null) {
            Toaster.error("Couldn't create the cuts", "Please try again.");
            return;
        }
        setCutOfferOpen(false);
        if (created.length === 0) {
            Toaster.success("Already cut", "This design already has a cut for every platform.");
            return;
        }
        Toaster.success(
            `${created.length} ${created.length === 1 ? "cut" : "cuts"} created`,
            "Nothing has been rendered yet — look through them, then Export renders every one."
        );
    }, [createCuts]);

    /** Decline the offer: export the single film unchanged, no cuts created. */
    const declineCutOffer = useCallback(() => {
        setCutOfferOpen(false);
        void render();
    }, [render]);

    // ── A design made on its own can become a post ───────────────────────
    // The post this film belongs to, created and linked in ONE transaction by
    // the backend — a design is not client-writable (firestore.rules denies it
    // outright, which is why renaming needed its own PATCH), so this is a
    // backend write whichever surface asks.
    //
    // Pressing twice is a no-op that returns the first post's id, so the
    // button needs no guard beyond `submitting` against a double-click, and a
    // user who presses it twice gets one post rather than two.
    const [newPost, setNewPost] = useState<{ contentId: string; attachedRender: boolean } | null>(
        null
    );
    const [linking, setLinking] = useState(false);

    const openPost = useCallback((contentId: string) => {
        router.push(`/contents/${contentId}` as never);
    }, []);

    /**
     * Create the post — and STAY HERE.
     *
     * Settled (§6.6.2): opening the post throws you out of a film you may
     * still be editing, so the confirmation carries "Open it" and the choice
     * stays the user's. The strip under the header is that confirmation.
     */
    const createPost = useCallback(async () => {
        if (!brandId || !designId || linking) return;
        if (design?.contentId) {
            openPost(design.contentId);
            return;
        }
        setLinking(true);
        try {
            const res = await HttpWrapper.fetch(
                `/api/design/brands/${brandId}/designs/${designId}/content`,
                { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }
            );
            const data = (await res.json()) as {
                contentId?: string;
                alreadyLinked?: boolean;
                attachedRender?: boolean;
            };
            if (!data?.contentId) {
                Toaster.error("Couldn't create the post", "Please try again.");
                return;
            }
            setNewPost({ contentId: data.contentId, attachedRender: !!data.attachedRender });
            // The design now carries contentId, which is what flips the button
            // to "Open its post" — and what makes the cuts offer appear, since
            // a standalone design is offered nothing (§7.9.3).
            await load();
            void reloadCuts();
        } catch {
            Toaster.error("Couldn't create the post", "Please try again.");
        } finally {
            setLinking(false);
        }
    }, [brandId, designId, linking, design?.contentId, openPost, load, reloadCuts]);

    // ⚠️ Refitted whenever the window changes, not only on a drag.
    // Someone who sized their panels on an external monitor and unplugged
    // it would otherwise come back to a stage of no width: the panels keep
    // the widths they were given and nothing is left between them.
    // Whether this design has a film in it. Read by the layout below as
    // well as by the panel, so it is declared before both.
    const written = !!design?.projectPrefix;

    const { width: windowWidth } = useBreakpoints();

    // ── An empty film folds the timeline, and nothing else ───────────────
    // It used to widen the prompt to about half the window as well, on the
    // reasoning that an empty design has nothing to look at. In use that
    // reads as the panel RESIZING ITSELF: the one column you work in is a
    // different width on the way in than it is a minute later, and the jump
    // lands exactly when the first scene arrives and your attention is on
    // the stage. A panel that changes width on its own is harder to live
    // with than one that is narrower than it could have been, so the width
    // is now whatever the person chose, always.
    //
    // The timeline still folds, which is a different claim: it has no rows
    // to draw, so it would be a band of empty ruler. `nudged` is how a
    // person takes that back — open it yourself and it stays open.
    const [nudged, setNudged] = useState(false);
    const timelineFolded = !written && !nudged;

    // Reset when a film arrives, so the NEXT empty design gets its own
    // opening shape rather than inheriting a nudge from this one.
    const wasWritten = useRef(written);
    useEffect(() => {
        if (written && !wasWritten.current) setNudged(false);
        wasWritten.current = written;
    }, [written]);

    const panes = useMemo(
        () => fitPanes(layout.left, layout.right, windowWidth),
        [layout.left, layout.right, windowWidth]
    );
    const timelineOpen = timelineFolded ? false : layout.timeline;

    const resizePane = useCallback(
        (side: "left" | "right", proposed: number, settle: boolean) => {
            setLayout((prev) => {
                // From what is ON SCREEN, not from the stored layout: the
                // two differ whenever fitPanes has had to clamp for the
                // window, and starting from the stored one would make the
                // first drag jump by however much it clamped.
                const base = side === "left" ? panes.left : panes.right;
                const other = side === "left" ? panes.right : panes.left;
                const min = side === "left" ? LEFT_MIN : RIGHT_MIN;
                const width = clampPaneWidth(proposed, min, other, windowWidth);
                const next =
                    side === "left"
                        ? { ...prev, left: width, right: panes.right }
                        : { ...prev, right: width, left: base === panes.left ? prev.left : panes.left };
                // Written once on release, not on every frame of a drag:
                // a storage write per pointer move is a lot of writes for
                // a number nobody reads until the next visit.
                if (settle) saveLayout(next);
                return next;
            });
        },
        [windowWidth, panes]
    );

    const toggleTimeline = useCallback(() => {
        setNudged(true);
        setLayout((prev) => {
            const next = { ...prev, timeline: !prev.timeline };
            saveLayout(next);
            return next;
        });
    }, []);

    const status = designStatus(design);
    const effectiveGate = resolveDesignGate(gate, tokens.state, design);
    // ── What the EXPORT is walled by, which is not what writing is ───────
    // A still, and a carousel of stills, is a screenshot: the backend charges
    // it nothing and answers 200 even on an empty wallet. So the export has
    // its own gate, and an exhausted wallet is not one of its walls. Writing
    // keeps its own, because writing is never free.
    const exportGate = resolveExportGate(gate, tokens.state, design);
    const exportIsFree = designExportIsFree(design);
    const aspect = designAspect(design);
    const scenes = design?.scenes;
    const serverClips = design?.clips;
    // What the user asked for, over what the server last said. Identical to
    // `serverClips` — the same array, so nothing below re-renders — whenever
    // nothing is in flight, which is almost always.
    const { clips, pending: pendingClipIds } = useMemo(
        () => applyPending(serverClips ?? EMPTY_CLIPS, pendingOps),
        [serverClips, pendingOps]
    );
    const totalMs = timelineDurationMs(design?.durationMs, scenes, clips);

    // Retire an edit once the server's own answer carries it. Keyed on the
    // clips themselves, so it runs on every reload and on nothing else.
    useEffect(() => {
        if (pendingOps.length === 0) return;
        setPendingOps((ops) => retireSettled(serverClips ?? EMPTY_CLIPS, ops));
    }, [serverClips, pendingOps.length]);

    // What the collapsed strip reports, so hiding the timeline does not
    // hide the fact that there is something in it.
    const rowCount = useMemo(
        () => timelineTracks(clips, scenes).length,
        [clips, scenes]
    );

    const seen = hasBeenSeen(design);

    /*
     * Someone has this design on their own computer.
     *
     * The backend refuses every edit from here while that is true, so the
     * screen says so and stops offering the buttons rather than letting
     * the user find out from a 409. Reading is untouched: the script, the
     * stills and the thread are all still worth looking at.
     */
    const checkedOut = isCheckedOut(design);

    const takeBack = useCallback(async () => {
        if (!brandId || !designId) return;
        try {
            await HttpWrapper.fetch(
                `/api/design/brands/${brandId}/designs/${designId}/checkin`,
                { method: "POST", body: JSON.stringify({ force: true }) }
            );
            Toaster.success(
                "Taken back",
                "This design can be edited here again."
            );
            await load();
        } catch {
            Toaster.error("Could not take it back", "Try again in a moment.");
        }
    }, [brandId, designId, load]);

    // The scene under the playhead, unless the user picked one explicitly.
    const activeSceneId = selectedSceneId ?? sceneAt(scenes, positionMs)?.id ?? null;

    // Choosing a scene by hand clears the element. They are two answers to
    // "what are we looking at", and leaving a stale element selected while
    // the user moves to another scene makes the inspector lie.
    const onSelectScene = useCallback((id: string | null) => {
        setSelectedSceneId(id);
        setSelection(null);
        setSelectedClipId(null);
    }, []);

    const onSeek = useCallback((ms: number) => {
        setPositionMs(ms);
        setSelectedSceneId(null);
        setSelectedClipId(null);
    }, []);

    // ── Clicking something on the timeline ───────────────────────────────
    // Seeks to where it starts, which is the one thing a person always
    // means by clicking a clip: a voiceover row tells you nothing until the
    // film is at the moment it speaks.
    //
    // It does NOT populate the inspector. The inspector's properties are
    // the element's COMPUTED style, which only the player can report, and
    // an inspector filled in from a clip would show "unset" for a headline
    // that is plainly navy. So a clip selects itself on the timeline, and
    // clicking it in the player is still how you edit it.
    const onSelectClip = useCallback((clip: DesignClip) => {
        setPositionMs(clip.startMs ?? 0);
        // The inspector describes the element the PLAYER reported, and
        // picking a clip here means we are looking at something else. A
        // stale element left in the panel is not merely untidy: an edit
        // typed into it applies to the headline someone clicked a minute
        // ago rather than to the clip that is plainly highlighted.
        setSelection(null);
        if (clip.kind === "scene") {
            setSelectedClipId(null);
            return;
        }
        setSelectedClipId(clip.elementId);
        setSelectedSceneId(null);
    }, []);

    // ── The timeline, written once ───────────────────────────────────────
    // Mounted in two places — under the three desktop panes, and under the
    // stage on a phone. Two copies of eleven props is two copies that drift,
    // and the one that drifts is the phone's, because it is the one nobody
    // looks at while building the desktop layout.
    // ── The timeline, and the bar that hides it ─────────────────────────
    // Hidden it is a strip with a label, not nothing: a timeline that
    // vanished with no way back would be a feature someone loses by
    // accident. The strip says how many rows are waiting, so the cost of
    // bringing it back is visible before you do.
    const timelineBar = (
        <Pressable
            onPress={toggleTimeline}
            style={styles.timelineBar}
            accessibilityRole="button"
            accessibilityState={{ expanded: timelineOpen }}
            accessibilityLabel={timelineOpen ? "Hide the timeline" : "Show the timeline"}
        >
            <Text style={styles.timelineBarLabel}>
                {timelineOpen ? "Hide timeline" : `Show timeline${rowCount ? ` · ${rowCount} rows` : ""}`}
            </Text>
            <Text style={styles.timelineBarChevron}>{layout.timeline ? "▾" : "▴"}</Text>
        </Pressable>
    );

    const timeline = (
        <>
            {timelineBar}
            {!timelineOpen ? null : (
            <>
            <StudioTimeline
                clips={clips}
                scenes={scenes}
                totalMs={totalMs}
                positionMs={positionMs}
                selectedSceneId={activeSceneId}
                selectedClipId={selectedClipId}
                onSeek={onSeek}
                onSelectScene={onSelectScene}
                onSelectClip={onSelectClip}
                onRetimeClip={retimeClip}
                onDeleteClip={deleteClip}
                onAddAt={(track, atMs) =>
                    setAddAt({
                        trackIndex: track.index,
                        rowLabel: track.label,
                        rowKind: track.kind,
                        atMs,
                    })
                }
                busy={submitting}
                pendingClipIds={pendingClipIds}
            />
            {addAt && (
                <TimelineAddBar
                    target={addAt}
                    assets={assets.map((a) => ({ path: a.path, name: a.name, kind: a.kind }))}
                    busy={submitting}
                    onClose={() => setAddAt(null)}
                    onPlaceAsset={(assetPath, type) => addAtMoment({ type, assetPath })}
                    onAskFor={(intent, type) => addAtMoment({ type, intent })}
                />
            )}
            </>
            )}
        </>
    );

    // ── The conversation beside the film ────────────────────────────────
    // One thread per film, on the `design` module — which runs on
    // TaskDesign and therefore on Claude Opus 4.8, not on the chat lane's
    // Gemini Flash. The backend's TaskForModule is the other half of that.
    //
    // The selection travels as a focus chip rather than as words in the
    // message: a chip is addressed (`film-element`, with the element's own
    // id), shown to the user before they send, and removable. "Make this
    // bigger" typed with nothing selected is then plainly a question about
    // the whole film rather than a guess the model has to make.
    const focusItems = useMemo<Focus[]>(() => {
        if (!selection || !designId) return [];
        return [
            {
                id: `film:${selection.elementId}`,
                focusText: selectionLabel(selection),
                focusArea: {
                    type: "film-element",
                    designId,
                    elementId: selection.elementId,
                    sceneId: selection.sceneId || undefined,
                    tag: selection.tag,
                    text: selection.text || undefined,
                },
            },
        ];
    }, [selection, designId]);

    // ── The chat can start the film, so the screen has to notice ────────
    // The poll above only runs while isAuthoring(design), and `design` is
    // whatever this screen last fetched. That was fine while the brief was
    // a button HERE: submitting it set the status locally and the poll took
    // over. The chat's start_design_authoring tool queues the job on the
    // server and tells only the conversation, so the screen never learned
    // it was authoring, the poll never started, and the film the chat had
    // just promised would "appear beside you" did not — until a reload,
    // where it turned out to have been written all along.
    //
    // One fetch when a turn ENDS is enough: it sees `queued`, and the poll
    // carries it from there. On the leading edge instead of every call,
    // because onBusyChange also fires false on mount, and the screen has
    // just loaded.
    const chatWasBusy = useRef(false);
    const onChatBusyChange = useCallback(
        (busy: boolean) => {
            const ended = chatWasBusy.current && !busy;
            chatWasBusy.current = busy;
            if (ended) void load();
        },
        [load],
    );

    // ── The studio's own state, over the box they type in ───────────────
    // This used to be two things in two wrong places: a red band across
    // the top of the page, and "Try preparing again" at the very bottom
    // of the left column under the composer. On a screen whose left side
    // IS a conversation, the user is looking at the thread and typing
    // underneath it; the top of the page is out of view and the foot of
    // the column is below the fold.
    //
    // So one strip, directly above the composer, carrying whichever of
    // the two states is true: work running somewhere else — which the
    // page header showed and the chat did not, so a preparation looked
    // like nothing happening — or the failure and the action that clears
    // it.
    const statusStrip =
        !status.busy && !status.bad ? null : (
            <View style={[styles.notice, status.bad && styles.noticeBad]}>
                {status.busy ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                    <View style={styles.noticeDot} />
                )}
                <Text style={styles.noticeText}>{status.detail}</Text>
                {status.bad && design?.previewStatus === "failed" && (
                    <Pressable
                        onPress={preview}
                        disabled={submitting || isPreviewing(design)}
                        style={({ pressed }) => [
                            styles.noticeBtn,
                            (pressed || submitting) && styles.headerRenderDim,
                        ]}
                        accessibilityRole="button"
                    >
                        <Text style={styles.noticeBtnLabel}>
                            {isPreviewing(design) ? "Preparing…" : "Try again"}
                        </Text>
                    </Pressable>
                )}
            </View>
        );

    // ── What the gate let through, over the box they type in ────────────
    // The same strip as the one above, in the same place, because it answers
    // the same question about the same film: something here is worth knowing
    // before you press Render. It is NOT folded into designStatus — every
    // state that one reports is busy or bad and carries a "Try again", and
    // this film is finished, renders, and would reach the same answer if the
    // gate ran again. See components/designs/design-warnings.ts.
    //
    // A warning, not a block: the Render button is untouched. The reasoning
    // is written down at CHECK_WARNINGS_BLOCK_RENDER.
    const notes = checkNotice(design);
    const checkStrip = !notes ? null : (
        <View style={[styles.notice, styles.noticeWarn]}>
            <View style={[styles.noticeDot, styles.noticeDotWarn]} />
            <View style={styles.noticeBody}>
                {notes.foldable ? (
                    <Pressable
                        onPress={() => setNotesOpen((open) => !open)}
                        accessibilityRole="button"
                        // The count alone says nothing about what it will do,
                        // and a screen reader reaches the title before any of
                        // the lines it hides.
                        accessibilityLabel={
                            notesOpen ? `${notes.title}, hide` : `${notes.title}, show`
                        }
                        // Both, deliberately. accessibilityState is the
                        // native API; react-native-web 0.21 dropped it in
                        // favour of forwarding aria-* props, so on web the
                        // element shipped with no aria-expanded at all until
                        // this line — checked on the rendered page, not
                        // assumed.
                        accessibilityState={{ expanded: notesOpen }}
                        aria-expanded={notesOpen}
                    >
                        <Text style={styles.noticeTitle}>
                            {notes.title} {notesOpen ? "▴" : "▾"}
                        </Text>
                    </Pressable>
                ) : (
                    <Text style={styles.noticeTitle}>{notes.title}</Text>
                )}
                {(notesOpen || !notes.foldable) &&
                    notes.lines.map((line, i) => (
                        <Text key={`${i}-${line}`} style={styles.noticeText}>
                            {line}
                        </Text>
                    ))}
            </View>
        </View>
    );

    // Both strips, the state of the work first and then what the gate had to
    // say — so the line nearest the composer is the one about the film
    // itself, which in the ordinary case (nothing running, nothing failed) is
    // the only one there is.
    /*
     * Above both, because it outranks both.
     *
     * The other two strips are about work on THIS film; this one says the
     * film is not here to work on. Read after them, a line about a failed
     * preview would send someone to press Try again on a design that
     * cannot take it.
     */
    const checkedOutStrip = !checkedOut ? null : (
        <DesignCheckedOutBanner design={design} onTakeBack={takeBack} />
    );

    const composerNotice =
        !statusStrip && !checkStrip && !checkedOutStrip ? null : (
            <>
                {checkedOutStrip}
                {statusStrip}
                {checkStrip}
            </>
        );

    // ⚠️ Not before the route has resolved. useLocalSearchParams returns {}
    // on the first render, and a thread created in that window is bound to
    // no film — designStudioBrief returns nothing for an empty designId, so
    // the studio would answer about nothing in particular.
    const studioChat = !designId ? null : (
        <AIChatPanel
            module="design"
            contextId={designId}
            title="Design Studio"
            isCompact
            /*
             * Says the brief is already in the conversation, and opens it.
             *
             * Named by the content when there is one, because "Context
             * attached" beside a film made for a specific post does not
             * answer the question the user actually has — which is whether
             * it knows about THAT post.
             */
            contextChip={
                aiContext && aiContext.blocks.length > 0 ? (
                    <AiContextChip
                        blocks={aiContext.blocks}
                        /* From the blocks, not from contentId: a
                           hand-written label stopped being true the moment
                           a third block (the brand kit) was added. */
                        label={contextLabel(aiContext)}
                        /* And what it can go and GET. The standing context
                           is ~270 tokens now; naming only what was handed
                           over describes less than the agent can do. */
                        reach={aiContext.reach}
                    />
                ) : undefined
            }
            // ── The opening line depends on whether there IS a film ──────
            // "What should change?" in front of an empty canvas is a
            // question about nothing, and "Tighten the hook" is a chip that
            // cannot work. A film that does not exist yet is asked for;
            // one that does is changed.
            heroTitle={written ? "What should change?" : "What should this film be?"}
            welcomeText={
                written
                    ? undefined
                    : "Describe it — length, what it says, how it ends. I'll write it, fetch the photographs and voiceovers it needs, and it will appear beside you."
            }
            heroSuggestions={
                written
                    ? undefined
                    : // Short enough to fit the panel at its narrowest.
                      // A chip wider than the lane is clipped at both ends
                      // and reads as a broken string rather than a choice.
                      [
                          "A 10s reel for our cold brew",
                          "A product launch teaser",
                          "An explainer with a voiceover",
                      ]
            }
            placeholder={written ? "Ask for a change…" : "Describe the film you want…"}
            /*
               The thread stays readable — it is most of what someone comes
               to this screen for — but a new turn would ask the backend for
               an edit it refuses, so the composer goes rather than failing.
            */
            readOnly={checkedOut}
            readOnlyNote={
                checkedOut
                    ? `${checkedOutLine(design)} It can be changed here once it is checked in.`
                    : undefined
            }
            focusItems={focusItems}
            onRemoveFocusItem={() => setSelection(null)}
            onBusyChange={onChatBusyChange}
            onUserMessage={nameFromPrompt}
            // The studio's status, in the one header this column has. It
            // used to be a strip of its own above the panel, which spent a
            // band of a narrow column on one sentence.
            // Short in the header, in full in the notice over the composer:
            // a validator sentence truncated to one line says nothing.
            subtitle={status.bad ? status.text : status.detail || "Ready when you are."}
            subtitleBad={status.bad}
            composerNotice={composerNotice}
            // ── The two dead bands, and where they came from ─────────────
            // The panel self-insets for the notch and the home indicator
            // when it is mounted edge-to-edge. Here it is not: the page
            // header above it already clears the status bar, and the
            // AppLayout around it already insets the bottom. So on a phone
            // both insets were applied twice — a white band between the
            // pane tabs and the panel's title, and another under the
            // composer, each the height of a system inset and neither of
            // them anything.
            parentHandlesSafeArea
            // The screen is already named, in the page header directly
            // above. A second solid title bar underneath it spent a band
            // of a one-column phone layout saying so again, so the
            // controls float over the thread instead and the thread runs
            // the full height.
            floatingHeader
        />
    );

    // ── Render, in the page header ──────────────────────────────────────
    // The one high-stakes action on this screen, so it sits where the
    // screen's page-level actions are rather than at the foot of the
    // conversation, under whatever the user last typed.
    //
    // Absent entirely until there is a film: a dimmed Render on an empty
    // design says there is an action here and then refuses it, which reads
    // as broken rather than as not-yet-ready.
    const renderAction = !written ? null : (
        <Pressable
            key="render"
            onPress={exportPress}
            disabled={submitting || isRendering(design) || isPreviewing(design) || checkedOut}
            style={({ pressed }) => [
                styles.headerRender,
                (pressed ||
                    submitting ||
                    isRendering(design) ||
                    isPreviewing(design) ||
                    checkedOut) &&
                    styles.headerRenderDim,
            ]}
            accessibilityRole="button"
        >
            <Text style={styles.headerRenderLabel}>
                {checkedOut
                    ? "On a computer"
                    : isRendering(design)
                      ? "Rendering…"
                      : isPreviewing(design)
                        ? "Preparing…"
                        : // ⚠️ "free" on the button, never a price. The only
                          // authoritative figure is the one the render endpoint
                          // answers with, and quoting our own arithmetic here is
                          // quoting a number free to disagree with the bill.
                          exportIsFree
                          ? "Export · free"
                          : "Render"}
            </Text>
        </Pressable>
    );

    // ── Post from a design, in the header ────────────────────────────────
    // A design has carried `contentId` as an optional field since v3 and
    // nothing could ever set it, so a film made in the Playground was
    // watchable and nothing else — posting it meant creating a content by
    // hand, making a SECOND design from it, and redoing the work.
    //
    // Shown whatever state the film is in, deliberately. Thinking of the
    // design first often happens before the render, and a post made early sits
    // on the calendar while the film catches up: a later render attaches it on
    // its own (§6.3). Only a design nobody has read yet gets no button, because
    // until the first GET lands we cannot tell "create" from "open".
    const postAction = !loadedOnce ? null : (
        <Pressable
            key="post"
            onPress={createPost}
            disabled={linking}
            style={({ pressed }) => [styles.headerPost, (pressed || linking) && styles.headerRenderDim]}
            accessibilityRole="button"
            accessibilityLabel={design?.contentId ? "Open this design's post" : "Create a post from this design"}
        >
            {linking ? (
                <ActivityIndicator size="small" color={colors.primary} />
            ) : (
                <Text style={styles.headerPostLabel}>
                    {design?.contentId ? "Open its post" : "Create a post"}
                </Text>
            )}
        </Pressable>
    );

    const briefPanel = (
        <StudioBriefPanel
            brief={brief}
            renderUrl={design?.renderUrl}
            previewUrl={design?.previewUrl}
            onBriefChange={(t) => {
                briefRef.current = t;
                setBrief(t);
            }}
            status={status}
            gate={effectiveGate}
            /* The wallet wall is about WRITING, which is never free. Told
               alongside it, this is what stops that wall reading as one over
               the export too — the backend would answer 200 for a photo on an
               empty wallet, and the button says so. */
            exportIsFree={exportIsFree}
            exportGate={exportGate}
            tokenState={tokens.state}
            written={written}
            authoring={isAuthoring(design)}
            rendering={isRendering(design)}
            preparing={isPreviewing(design)}
            submitting={submitting}
            linkedToContent={!!design?.contentId}
            onAuthor={author}
            onRender={render}
            chat={studioChat}
        />
    );

    // Default to the live player when nothing is rendered yet: a written
    // design with no film is exactly the case stills were a stand-in for.
    // Once a render exists the FILE leads, because that is what gets
    // published, and the toggle is there to check a rewrite before paying to
    // render it again.
    // A capability, not a platform. It used to name the web, which is how
    // the whole of Phase 11's selection went missing on a phone.
    const canGoLive = !!design?.previewUrl;

    // Resizable panes ARE a platform: see the divider below.
    const webPanes = Platform.OS === "web";
    const showLive = canGoLive && (live || !design?.renderUrl);

    const masterStage = (
        <StudioStage
            previewUrl={design?.previewUrl}
            live={showLive}
            selection={selection}
            onSelectElement={setSelection}
            renderUrl={design?.renderUrl}
            posterUrl={design?.posterUrl}
            frames={design?.previewFrames}
            aspect={aspect}
            positionMs={positionMs}
            totalMs={totalMs}
            playing={playing}
            busy={status.busy}
            busyLabel={status.busy ? status.text : undefined}
            loop={loop}
            onPlayPause={() => setPlaying((p) => !p)}
            onSeek={onSeek}
            onToggleLoop={() => setLoop((l) => !l)}
            onPositionFromVideo={setPositionMs}
        />
    );

    // ── The canvas follows the chip ──────────────────────────────────────
    // The master gets StudioStage, which is the live player, the preview
    // frames and one transport over the whole film. A cut gets none of those:
    // all three are produced for index.html, and a cut is a sibling root the
    // web renders no player for. Mounting the master's player under a cut's
    // name would be the worst outcome available — a canvas that looks right
    // and is showing a different film — so a cut shows what honestly exists
    // for it. See components/designs/CutStage.tsx.
    const onMaster = activeCut.isMaster;
    const stage = onMaster ? masterStage : <CutStage chip={activeCut} exports={design?.exports} />;

    // The row itself. Absent for a single-platform post and for a standalone
    // design, which must behave exactly as they do today: no chips, no
    // variation, no second render.
    const cutRow = !cutsWorthShowing(cutsAnswer) ? null : (
        <CutChips
            chips={chips}
            activeKey={activeCut.key}
            onSelect={setActiveCutKey}
            onOfferCuts={askAboutCuts ? () => setCutOfferOpen(true) : undefined}
            offerLabel={
                askAboutCuts
                    ? `Cut for ${cutsToCreate.length} ${
                          cutsToCreate.length === 1 ? "platform" : "platforms"
                      }`
                    : undefined
            }
            busy={creatingCuts}
        />
    );

    // ── Live or the rendered file ───────────────────────────────────────
    // Lifted out of the desktop column because the phone needs it too, and
    // did not have it: `live` starts false, so `showLive` is false for any
    // design that has been rendered — and with the toggle only in the xl
    // branch, a phone could not reach the live film at all. Which is the
    // whole of Phase 17b, unreachable by the users it was built for.
    //
    // Only on the master: the toggle chooses between ITS player and ITS file,
    // and a cut has neither, so on a cut it would switch nothing.
    const sourceTabs = onMaster && canGoLive && !!design?.renderUrl && (
        <View style={styles.sourceTabs}>
            {[
                { on: showLive, label: "Live", v: true },
                { on: !showLive, label: "Rendered film", v: false },
            ].map((t) => (
                <Pressable
                    key={t.label}
                    onPress={() => setLive(t.v)}
                    style={[styles.sourceTab, t.on && styles.sourceTabOn]}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: t.on }}
                >
                    <Text style={[styles.sourceLabel, t.on && styles.sourceLabelOn]}>{t.label}</Text>
                </Pressable>
            ))}
        </View>
    );

    const sidePanel = (
        <StudioSidePanel
            scenes={scenes}
            frames={design?.previewFrames}
            brief={brief}
            selectedSceneId={activeSceneId}
            selection={selection}
            revisions={design?.revisions}
            currentPrefix={design?.projectPrefix}
            onRestore={restore}
            restoring={submitting}
            assets={assets}
            onAddMedia={addMedia}
            onOpenAsset={openAsset}
            playingAsset={playingAsset}
            captions={captions}
            script={script}
            onEditLine={editLine}
            onScene={changeScenes}
            busyScenes={submitting}
            onEditElement={editElement}
            editing={submitting}
            editError={editError}
            onSelectScene={onSelectScene}
            onSeek={setPositionMs}
        />
    );

    return (
        <AppLayout>
            <PageHeader
                title={design?.name || (loadedOnce ? "Design" : "Loading…")}
                onTitleChange={rename}
                subtitle={
                    design
                        ? /*
                           * What it IS, then what it is doing. A design's canvas
                           * does not say which: a photo post and a carousel of
                           * photos are both 1080×1080, and the whole difference
                           * is how many files come out at the end.
                           *
                           * Only with a `design` in hand, not merely `loadedOnce`
                           * — the label reads an ABSENT kind as "Video", which is
                           * right for a design that predates the field and a lie
                           * for one nobody has read yet.
                           */
                          `${designKindLabel(design)} · ${status.bad ? status.text : status.detail}`
                        : loadedOnce
                          ? status.bad
                              ? status.text
                              : status.detail
                          : "Fetching this design — what you can see is not final yet."
                }
                showBackButton
                mobileActions="all"
                /* Before the divider: making or opening a post is navigation
                   beside Render, which is the one action here that spends
                   money. */
                viewingActionButtons={postAction ? [postAction] : undefined}
                workflowActionButtons={renderAction ? [renderAction] : undefined}
            />
            {/* Under the header, across the whole page, so it is visible
                from the brief box, the stage and the timeline alike —
                without covering any of them. */}
            <LoadingStripe visible={!loadedOnce} label="Loading this design" />

            {/* ── The post was made, and you are still in the film ─────────
                Settled (§6.6.2): creating a post does NOT navigate — opening
                it would throw you out of a film you may still be editing. So
                the confirmation carries the way in, and the choice stays the
                user's. It is dismissible, because a strip that cannot be shut
                is a strip that eventually gets ignored. */}
            {newPost ? (
                <View style={styles.postedStrip}>
                    <Text style={styles.postedText}>
                        {newPost.attachedRender
                            ? "Post created, with this film already on it."
                            : "Post created. The film attaches itself when you render."}
                    </Text>
                    <Pressable
                        onPress={() => openPost(newPost.contentId)}
                        style={({ pressed }) => [styles.postedBtn, pressed && styles.headerRenderDim]}
                        accessibilityRole="button"
                        accessibilityLabel="Open the new post"
                    >
                        <Text style={styles.postedBtnLabel}>Open it</Text>
                    </Pressable>
                    <Pressable
                        onPress={() => setNewPost(null)}
                        style={({ pressed }) => [styles.postedClose, pressed && styles.headerRenderDim]}
                        accessibilityRole="button"
                        accessibilityLabel="Dismiss"
                        hitSlop={8}
                    >
                        <Text style={styles.postedCloseLabel}>✕</Text>
                    </Pressable>
                </View>
            ) : null}

            {xl ? (
                <View style={styles.desktop}>
                    <View style={styles.columns}>
                        <View style={[styles.leftPane, { width: panes.left }]}>{briefPanel}</View>
                        {/* ── Web only, and deliberately ──────────────────
                            `xl` is a width, not a platform: an iPad in
                            landscape is 1024pt and takes this branch. The
                            divider drives resizing with DOM pointer events
                            and setPointerCapture, which do not exist in
                            React Native — so on a tablet it would draw a
                            grab handle that cannot be grabbed. Better to
                            have no handle than a dead one; the panes keep
                            their saved widths. */}
                        {webPanes && (
                            <PaneDivider
                                width={panes.left}
                                side="left"
                                onResize={(w) => resizePane("left", w, false)}
                                onSettle={(w) => resizePane("left", w, true)}
                            />
                        )}
                        <View style={styles.centerPane}>
                            {cutRow}
                            {sourceTabs}
                            {stage}
                        </View>
                        {webPanes && (
                            <PaneDivider
                                width={panes.right}
                                side="right"
                                onResize={(w) => resizePane("right", w, false)}
                                onSettle={(w) => resizePane("right", w, true)}
                            />
                        )}
                        <View style={[styles.rightPane, { width: panes.right }]}>{sidePanel}</View>
                    </View>
                    {/* The MASTER's timeline, parsed from index.html. A cut is
                        a sibling root the web parses no scenes for, so while
                        one is open the rows below would belong to a different
                        film — drawing them under a cut's canvas is exactly the
                        kind of quiet disagreement the chip row exists to
                        prevent. */}
                    {onMaster && timeline}
                </View>
            ) : (
                <View style={styles.mobile}>
                    {/* Three columns do not fit a phone, and shrinking them
                        gives three unusable ones. The stage keeps the width
                        it needs and the other two take turns. */}
                    <View style={styles.paneTabs}>
                        {(["brief", "stage", "layers"] as MobilePane[]).map((p) => (
                            <Pressable
                                key={p}
                                onPress={() => setPane(p)}
                                style={[styles.paneTab, pane === p && styles.paneTabOn]}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: pane === p }}
                            >
                                <Text style={[styles.paneTabLabel, pane === p && styles.paneTabLabelOn]}>
                                    {p === "brief" ? "Brief" : p === "stage" ? "Film" : "Layers"}
                                </Text>
                            </Pressable>
                        ))}
                    </View>
                    {pane === "stage" && cutRow}
                    {pane === "stage" && sourceTabs}
                    <View style={styles.mobileBody}>
                        {pane === "brief" ? briefPanel : pane === "layers" ? sidePanel : stage}
                    </View>
                    {/* The timeline is the MASTER's — it is parsed from
                        index.html — so it stays folded while a cut is open
                        rather than drawing the wrong film's rows under it. */}
                    {pane === "stage" && onMaster && timeline}
                </View>
            )}

            {/* The question Export asks once, before it renders anything.
                Two buttons and no third option — see §7.5 and the file's own
                note on why "Create the cuts" deliberately stops. */}
            <CutOfferModal
                visible={cutOfferOpen}
                plans={cutsToCreate}
                onExportFilm={declineCutOffer}
                onCreateCuts={acceptCutOffer}
                onClose={() => setCutOfferOpen(false)}
                creating={creatingCuts}
            />

            {/* The asset preview the rest of the app uses, reused here so a
                file in the media panel opens the way a file opens
                everywhere else. */}
            <AssetPreviewModal
                previewImage={!!previewUrl}
                previewImageUrl={previewIsVideo ? null : previewUrl}
                previewVideoUrl={previewIsVideo ? previewUrl : null}
                setPreviewImage={(open) => {
                    const next = typeof open === "function" ? open(!!previewUrl) : open;
                    if (!next) setPreviewUrl(null);
                }}
                theme={theme}
            />
        </AppLayout>
    );
};

export default DesignDetail;

function useStyles(colors: ReturnType<typeof Colors>) {
    return useMemo(
        () =>
            StyleSheet.create({
                desktop: { flex: 1 },
                columns: { flex: 1, flexDirection: "row" },
                leftPane: {
                    // The width is state — see `panes`. This is everything
                    // else about the pane.
                    shadowColor: "#000",
                    shadowOffset: { width: 4, height: 0 },
                    shadowRadius: 12,
                    shadowOpacity: 0.06,
                    elevation: 6,
                    zIndex: 2,
                },
                centerPane: { flex: 1 },
                sourceTabs: {
                    flexDirection: "row",
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    backgroundColor: colors.black,
                },
                sourceTab: {
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                    borderRadius: 999,
                    backgroundColor: withAlpha(colors.white, 0.1),
                },
                sourceTabOn: { backgroundColor: colors.primary },
                sourceLabel: {
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    fontWeight: "700",
                    color: withAlpha(colors.white, 0.75),
                },
                sourceLabelOn: { color: colors.onPrimary },
                rightPane: {
                    shadowColor: "#000",
                    shadowOffset: { width: -4, height: 0 },
                    shadowRadius: 12,
                    shadowOpacity: 0.06,
                    elevation: 6,
                    zIndex: 2,
                },
                // ── The strip that hides the timeline ────────────────
                // Always present, even when the timeline is showing, so
                // the control is where it was and the panel does not jump.
                timelineBar: {
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    paddingVertical: 6,
                    backgroundColor: colors.card,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: -2 },
                    shadowRadius: 8,
                    shadowOpacity: 0.06,
                    elevation: 4,
                    zIndex: 1,
                },
                timelineBarLabel: {
                    fontSize: fs(10),
                    lineHeight: lh(14),
                    fontWeight: "600",
                    color: colors.textSecondary,
                },
                timelineBarChevron: {
                    fontSize: fs(9),
                    lineHeight: lh(13),
                    color: colors.textSecondary,
                },
                headerRender: {
                    backgroundColor: colors.primary,
                    borderRadius: 999,
                    paddingHorizontal: 18,
                    paddingVertical: 8,
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 10,
                    shadowOpacity: 0.3,
                    elevation: 3,
                },
                headerRenderDim: { opacity: 0.5, shadowOpacity: 0 },
                headerRenderLabel: {
                    fontSize: fs(12),
                    lineHeight: lh(16),
                    fontWeight: "700",
                    color: colors.onPrimary,
                },
                headerPost: {
                    backgroundColor: withAlpha(colors.primary, 0.1),
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                },
                headerPostLabel: {
                    fontSize: fs(12),
                    lineHeight: lh(16),
                    fontWeight: "700",
                    color: colors.primary,
                },
                postedStrip: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 9,
                    backgroundColor: withAlpha(colors.primary, 0.12),
                },
                postedText: {
                    flex: 1,
                    fontSize: fs(12),
                    lineHeight: lh(17),
                    color: colors.text,
                },
                postedBtn: {
                    backgroundColor: colors.primary,
                    borderRadius: 999,
                    paddingHorizontal: 14,
                    paddingVertical: 6,
                },
                postedBtnLabel: {
                    fontSize: fs(12),
                    lineHeight: lh(16),
                    fontWeight: "700",
                    color: colors.onPrimary,
                },
                postedClose: { paddingHorizontal: 4 },
                postedCloseLabel: {
                    fontSize: fs(12),
                    lineHeight: lh(16),
                    color: colors.textSecondary,
                },
                mobile: { flex: 1 },
                mobileBody: { flex: 1 },
                paneTabs: {
                    flexDirection: "row",
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    backgroundColor: colors.card,
                },
                paneTab: {
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 8,
                    borderRadius: 999,
                    backgroundColor: colors.tag,
                },
                paneTabOn: { backgroundColor: colors.primary },
                paneTabLabel: {
                    fontSize: fs(12),
                    lineHeight: lh(17),
                    fontWeight: "700",
                    color: colors.text,
                },
                paneTabLabelOn: { color: colors.onPrimary },
                // The strip over the composer. Tinted rather than outlined,
                // like every other surface in this app, and tight enough
                // that a long validator sentence does not take the thread's
                // space — it wraps, it does not scroll.
                notice: {
                    flexDirection: "row",
                    // Top, not centre: a validator sentence runs to several
                    // lines in a narrow pane, and a dot and a button floating
                    // halfway down a paragraph read as unrelated to it.
                    alignItems: "flex-start",
                    gap: 8,
                    marginHorizontal: 10,
                    marginBottom: 6,
                    paddingVertical: 8,
                    paddingHorizontal: 10,
                    borderRadius: 10,
                    backgroundColor: colors.tag,
                },
                noticeBad: { backgroundColor: withAlpha(colors.primary, 0.1) },
                noticeWarn: { backgroundColor: withAlpha(colors.yellow, 0.12) },
                noticeDot: {
                    width: 7,
                    height: 7,
                    marginTop: 5,
                    borderRadius: 4,
                    backgroundColor: colors.red,
                },
                noticeDotWarn: { backgroundColor: colors.yellow },
                // The gate's strip stacks a headline over one line per
                // finding, so its text needs a column of its own — the
                // failure strip is a single sentence and a button in a row.
                noticeBody: { flex: 1, gap: 2 },
                noticeTitle: {
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    fontWeight: "600",
                    color: colors.text,
                },
                noticeText: {
                    flex: 1,
                    fontSize: fs(11),
                    lineHeight: lh(16),
                    color: colors.text,
                },
                noticeBtn: {
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: colors.primary,
                },
                noticeBtnLabel: {
                    fontSize: fs(11),
                    lineHeight: lh(15),
                    fontWeight: "700",
                    color: colors.white,
                },
            }),
        [colors]
    );
}
