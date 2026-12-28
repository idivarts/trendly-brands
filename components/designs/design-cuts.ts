/**
 * Per-platform cuts, as the web studio draws them.
 *
 * ── What a cut is ─────────────────────────────────────────────────────────
 * One root document per platform, a SIBLING of index.html, laid out at that
 * platform's own canvas and to its own safe band. Reels, TikTok and Shorts all
 * take 1080x1920 and still want three cuts, because each app's caption and
 * action furniture sits differently — so the key is the PLATFORM, not the
 * aspect. The master (index.html) is the film made for nowhere in particular,
 * and it is what every reader that predates cuts still uses.
 *
 * ── Why the row comes from the backend and this file only shapes it ───────
 * `GET …/designs/:id/cuts` answers with the master, every cut with its DERIVED
 * state, and the Export offer. Two studios draw that row — the desktop and this
 * app — and a row each of them assembled from the design document would be two
 * implementations of "is this cut stale", disagreeing the day one of them was
 * wrong. So nothing here derives state; it labels it, orders it, and decides
 * what a chip can show.
 *
 * ── Why this is a module and not component code ───────────────────────────
 * This repo has jest and no React Native renderer, so a chip cannot be
 * rendered in a test. The rules about chips can be — which is why the four-word
 * lifecycle, the fallback when the active cut has been deleted under you, and
 * "is this row worth showing at all" live here with tests beside them, and
 * CutChips.tsx only draws what this returns.
 */
import type { Platform } from "@/shared-libs/firestore/trendly-pro/constants/platform";
import {
    designExportsForCut,
    type DesignCutRenderStatus,
    type IDesignCut,
    type IDesignExport,
} from "@/shared-libs/firestore/trendly-pro/models/design-v3";
import { SOCIAL_PLATFORM_MAP } from "@/constants/Socials";

/**
 * The master's key.
 *
 * ⚠️ The empty string, and not a word like "master": it is the value
 * `IDesignExport.cutKey` carries (absent) for a file index.html produced, and
 * `designExportsForCut(exports)` already treats absent and "" as the same cut.
 * A sentinel of our own would have to be translated at every boundary, and the
 * boundary nobody translates is the one that strands a film.
 */
export const MASTER_CUT_KEY = "";

/** A cut's state as the backend derives it, plus the two the master can be in. */
export type CutState = DesignCutRenderStatus;

/** One cut as `GET …/cuts` returns it: the document plus the derived fields. */
export interface DesignCutView extends IDesignCut {
    /**
     * The state to DRAW. Not `renderStatus` — a cut rendered from a revision
     * the design has since moved off reads "stale" here and still reads
     * "rendered" in the stored field, which cannot know about the edit.
     */
    state?: CutState;
    /** How many files this cut has produced — one for a film, N for a carousel. */
    exports?: number;
}

/** The first chip: the design's own index.html, reported by the same endpoint. */
export interface DesignMasterView {
    name?: string;
    src?: string;
    width?: number;
    height?: number;
    durationMs?: number;
    state?: CutState;
    thumbUrl?: string;
    exports?: number;
}

/** One cut the Export prompt would create. */
export interface DesignCutPlan {
    key: string;
    name: string;
    src: string;
    width: number;
    height: number;
    safeZone?: string;
    platforms?: Platform[];
    /** True when the design already has this cut, so the prompt can say so. */
    exists?: boolean;
}

/** Why Export is not asking about cuts. Mirrors the backend's CutOffer* keys. */
export type CutOfferReason =
    | "no_post"
    | "post_missing"
    | "no_platforms"
    | "single_platform"
    | "cuts_exist";

export interface DesignCutOffer {
    offer: boolean;
    reason?: CutOfferReason | string;
    plan?: DesignCutPlan[];
}

/** The whole answer from `GET …/designs/:designId/cuts`. */
export interface DesignCutsAnswer {
    master?: DesignMasterView;
    cuts?: DesignCutView[];
    offer?: DesignCutOffer;
    /** Only on a POST: which keys that call actually created. */
    created?: string[];
}

/** How a chip's state reads to a person, and how loud it should be. */
export type CutTone = "idle" | "busy" | "done" | "warn" | "bad";

export interface CutStateWords {
    label: string;
    tone: CutTone;
}

/**
 * The four-word lifecycle, said in a person's words.
 *
 * `stale` is the one that does not exist anywhere else in the design statuses:
 * rendered, then edited. The file is real and it is not what the cut says any
 * more, which is a different thing from both "rendered" and "no film yet" — and
 * the only one of the five a user can act on by re-rendering.
 */
export function cutStateWords(state: CutState | undefined): CutStateWords {
    switch (state) {
        case "rendering":
            return { label: "Rendering", tone: "busy" };
        case "rendered":
            return { label: "Rendered", tone: "done" };
        case "stale":
            return { label: "Rendered, then edited", tone: "warn" };
        case "failed":
            return { label: "Render failed", tone: "bad" };
        case "pending":
        default:
            return { label: "No film yet", tone: "idle" };
    }
}

/** A chip, with everything it draws resolved. */
export interface CutChip {
    /** "" for the master; the platform key otherwise. */
    key: string;
    /** What the chip says. */
    name: string;
    /** The root document this cut is, inside the project. */
    src: string;
    width?: number;
    height?: number;
    durationMs?: number;
    state: CutState;
    label: string;
    tone: CutTone;
    /** How many files this cut has produced. */
    exports: number;
    /** What the safe-zone gate said, by name. Never a blocker (§7.9.4). */
    warnings: string[];
    /** A real frame of this cut's own film, when one has been snapshotted. */
    thumbUrl?: string;
    platforms: Platform[];
    isMaster: boolean;
}

/** `cuts/instagram.html` when the backend did not say, so a chip can name a file. */
const srcForKey = (key: string): string =>
    key ? `cuts/${key.replace(/_/g, "-")}.html` : "index.html";

/** A cut with no name of its own still has to say where it goes. */
export function cutFallbackName(key: string, platforms: Platform[] | undefined): string {
    const labels = (platforms ?? [])
        .map((p) => SOCIAL_PLATFORM_MAP[p]?.label ?? p)
        .filter((v, i, a) => !!v && a.indexOf(v) === i);
    if (labels.length > 0) return labels.join(" + ");
    return SOCIAL_PLATFORM_MAP[key as Platform]?.label ?? key ?? "Cut";
}

/**
 * The chip row: the master first, then one chip per platform cut.
 *
 * Master first always, and never sorted with the rest — it is not a cut, it is
 * the film the studio opens, and a row whose first chip moved when a cut was
 * added would move the user's place under them.
 */
export function cutChips(answer: DesignCutsAnswer | null | undefined): CutChip[] {
    const out: CutChip[] = [];
    const m = answer?.master;
    const mWords = cutStateWords(m?.state);
    out.push({
        key: MASTER_CUT_KEY,
        name: m?.name?.trim() || "Master",
        src: m?.src?.trim() || "index.html",
        width: m?.width || undefined,
        height: m?.height || undefined,
        durationMs: m?.durationMs || undefined,
        state: m?.state ?? "pending",
        label: mWords.label,
        tone: mWords.tone,
        exports: m?.exports ?? 0,
        // The master carries no safe-zone warnings of its own in this answer —
        // the design's own check notes are a separate strip on the screen, and
        // repeating them on the chip would read as a second finding.
        warnings: [],
        thumbUrl: m?.thumbUrl || undefined,
        platforms: [],
        isMaster: true,
    });

    for (const c of answer?.cuts ?? []) {
        const key = (c?.key ?? "").trim();
        if (!key) continue; // "" is the master's and is never stored as a cut.
        const words = cutStateWords(c.state ?? c.renderStatus);
        out.push({
            key,
            name: c.name?.trim() || cutFallbackName(key, c.platforms),
            src: c.src?.trim() || srcForKey(key),
            width: c.width || undefined,
            height: c.height || undefined,
            durationMs: c.durationMs || undefined,
            state: c.state ?? c.renderStatus ?? "pending",
            label: words.label,
            tone: words.tone,
            exports: c.exports ?? 0,
            warnings: (c.checkWarnings ?? []).filter((w) => !!w?.trim()),
            thumbUrl: c.thumbUrl || undefined,
            platforms: c.platforms ?? [],
            isMaster: false,
        });
    }
    return out;
}

/**
 * The chip the canvas should be on.
 *
 * ⚠️ Falls back to the master when the key is not in the row. A cut can be
 * dropped from the desktop, or by another tab, while this screen has it open —
 * and a canvas left pointing at a cut that no longer exists draws nothing and
 * says nothing about why. The master always exists.
 */
export function activeCutChip(chips: CutChip[], key: string | null | undefined): CutChip {
    const found = chips.find((c) => c.key === (key ?? MASTER_CUT_KEY));
    return found ?? chips[0];
}

/**
 * Whether the row is worth drawing at all.
 *
 * A single-platform post must behave exactly as it does today: no chips, no
 * variation document, no second render. So the row appears only once there is
 * something to switch BETWEEN — a cut that exists — or something to offer.
 * A standalone design (`no_post`) sees neither, which is settled (§7.9.3).
 */
export function cutsWorthShowing(answer: DesignCutsAnswer | null | undefined): boolean {
    if (!answer) return false;
    if ((answer.cuts ?? []).length > 0) return true;
    return !!answer.offer?.offer;
}

/** What accepting the Export prompt would create — the plan minus what exists. */
export function missingCutPlans(answer: DesignCutsAnswer | null | undefined): DesignCutPlan[] {
    return (answer?.offer?.plan ?? []).filter((p) => !p.exists);
}

/**
 * Whether Export should ask before it renders.
 *
 * The question belongs at Export because that is the moment a film is about to
 * exist (§7.5). It is asked once: with cuts created, Export renders every one
 * of them without asking again, which the backend reports as `cuts_exist`.
 */
export function shouldAskAboutCuts(answer: DesignCutsAnswer | null | undefined): boolean {
    return !!answer?.offer?.offer && missingCutPlans(answer).length > 0;
}

/** "Instagram · 1080×1920 · reels safe area" — one line per cut in the prompt. */
export function cutPlanLine(plan: DesignCutPlan): string {
    const bits = [plan.name?.trim() || cutFallbackName(plan.key, plan.platforms)];
    if (plan.width > 0 && plan.height > 0) bits.push(`${plan.width}×${plan.height}`);
    if (plan.safeZone?.trim()) bits.push(`${plan.safeZone} safe area`);
    return bits.join(" · ");
}

/**
 * The sentence the prompt opens with, naming what the post targets.
 *
 * Said in full rather than as a count: "the post goes to Instagram, LinkedIn
 * and YouTube" is a fact the user can check against what they chose, where
 * "3 platforms" is one they have to go and look up.
 */
export function cutOfferSentence(plans: DesignCutPlan[]): string {
    const names = plans
        .map((p) => p.name?.trim() || cutFallbackName(p.key, p.platforms))
        .filter((v, i, a) => !!v && a.indexOf(v) === i);
    if (names.length === 0) return "";
    if (names.length === 1) return names[0];
    return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Each platform's cut state, keyed by platform.
 *
 * ── Who asks ──────────────────────────────────────────────────────────────
 * The CONTENT page, for its publish gate. A cut's film lands on that
 * platform's variation `attachments`, so that destination's readiness is a
 * question about the CUT — and "rendered, then edited" is the answer that
 * matters, because the files are there either way. The content page has no
 * other way to learn it: the pointer it holds (`designV3Ref`) describes the
 * master, and staleness is derived from a comparison only the backend makes.
 *
 * ⚠️ Keyed by the cut's `platforms`, not by its key. The key is a platform
 * today, but `platforms` is what a cut DECLARES it serves — two destinations
 * can genuinely share one layout (a personal LinkedIn and a LinkedIn page) —
 * and a gate keyed on the wrong one lets the second of them through. The key
 * is the fallback for a cut that declares nothing.
 *
 * A platform served by more than one cut is stale if ANY of them is: the
 * question being asked is "would publishing now ship a film the design has
 * moved off", and one stale cut is enough for that to be yes.
 */
export function cutStatesByPlatform(
    answer: DesignCutsAnswer | null | undefined
): Partial<Record<Platform, CutState>> {
    const out: Partial<Record<Platform, CutState>> = {};
    for (const c of answer?.cuts ?? []) {
        const key = (c?.key ?? "").trim();
        if (!key) continue; // "" is the master's; it has no cut state.
        const state = c.state ?? c.renderStatus ?? "pending";
        const platforms = (c.platforms ?? []).length > 0 ? c.platforms! : [key as Platform];
        for (const p of platforms) {
            if (!p) continue;
            if (out[p] === "stale") continue;
            out[p] = state;
        }
    }
    return out;
}

/** "3 cuts" / "1 cut" / "" — the marker the Designs list puts on a row. */
export function cutCountLabel(cuts: { key?: string }[] | null | undefined): string {
    const n = (cuts ?? []).filter((c) => !!c?.key?.trim()).length;
    if (n === 0) return "";
    return n === 1 ? "1 cut" : `${n} cuts`;
}

/**
 * What the stage draws for the cut that is open.
 *
 * The master has a live player and preview frames, which is what StudioStage
 * mounts. A cut has NEITHER — it is a root document the web never renders a
 * player for — so what it can show is, in order of honesty:
 *
 *   film   — its own rendered file. What would actually publish.
 *   slides — its exports, in publish order, when there is more than one.
 *   frame  — a snapshot taken when the cut was made. Not the film, a frame of
 *            it, and labelled as one.
 *   none   — nothing yet, with the reason, because "a grey box" and "this cut
 *            has not been rendered" are not the same message.
 */
export type CutMedia =
    | { kind: "film"; url: string; posterUrl?: string }
    | { kind: "slides"; urls: string[] }
    | { kind: "frame"; url: string }
    | { kind: "none"; reason: string };

export function cutMedia(
    chip: CutChip | null | undefined,
    exports: IDesignExport[] | null | undefined
): CutMedia {
    if (!chip) return { kind: "none", reason: "Nothing to show yet." };
    // Sorted by index, never by the order the entries arrived: exports are
    // appended as files land, so a retried slide lands after its successors
    // and document order is finish order.
    const files = designExportsForCut(exports ?? [], chip.key || undefined).filter((e) => !!e.url);

    if (files.length > 1) return { kind: "slides", urls: files.map((f) => f.url) };
    if (files.length === 1) {
        const f = files[0];
        if (f.type === "image") return { kind: "frame", url: f.url };
        return { kind: "film", url: f.url, posterUrl: f.posterUrl };
    }
    if (chip.thumbUrl) return { kind: "frame", url: chip.thumbUrl };
    return { kind: "none", reason: cutEmptyReason(chip) };
}

/**
 * Why a cut has nothing to show, in the words of its own state.
 *
 * ⚠️ These sentences must not promise what THIS studio can do. The brief says
 * "the web render path takes the same parameter", and it does not: the
 * backend's render endpoint takes `{force, quality}` and renders the design's
 * own index.html, so Export HERE renders the master and nothing else. A cut's
 * film comes from a per-cut export in Trendly Studio on the desktop.
 *
 * The first version of this said "Export renders every cut this design has",
 * which read perfectly and was false — a user would have pressed Export,
 * watched the master render, and been left wondering why four chips still said
 * "No film yet". Saying where the film actually comes from costs one sentence
 * and saves that.
 */
export function cutEmptyReason(chip: CutChip): string {
    switch (chip.state) {
        case "rendering":
            return "This cut is rendering. Its film appears here when it lands.";
        case "failed":
            return "This cut's last render failed. Export it again from Trendly Studio on your computer.";
        case "stale":
            return "This cut was rendered and then edited, and its file is gone.";
        default:
            return "This cut has not been rendered yet. Export it from Trendly Studio on your computer — Export here renders the master.";
    }
}

/** "1080×1920 · 10s", or "" when the cut's canvas was never read. */
export function cutCanvasLabel(chip: CutChip | null | undefined): string {
    if (!chip?.width || !chip?.height) return "";
    const seconds = chip.durationMs ? ` · ${Math.round(chip.durationMs / 1000)}s` : "";
    return `${chip.width}×${chip.height}${seconds}`;
}

/**
 * What to tell the user about where a chat edit will land.
 *
 * ⚠️ This is the honest statement of a real limit, not a hint. The studio chat
 * carries the design's cut list in its standing context and the convention the
 * backend states there is: *the user's message names which cut is open when it
 * is not the master; when it does not, the master is what a change lands in.*
 * The web chat has no structured way to say "this cut" — a focus area is a
 * typed union mirrored in the backend and there is no member for a cut — so
 * naming it in the message is how it is done, and the user can only do that if
 * they are told. Empty for the master, where there is nothing to say.
 */
export function cutChatNote(chip: CutChip | null | undefined): string {
    if (!chip || chip.isMaster) return "";
    return `Ask for a change to "${chip.name}" by name — say it in your message (${chip.src}), or the edit lands in the master.`;
}
