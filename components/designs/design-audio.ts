/**
 * What the Hyperframes `audio` verb found wrong with a film's sound, in the
 * user's terms.
 *
 * ── Why these are separate from designStatus ───────────────────────────────
 * design-status.ts answers "what is happening to this design, and did it
 * work". Every state it reports is either busy or bad, and the strip it drives
 * carries a "Try again" button. These are neither: the film is FINISHED, it
 * renders, and something about it will sound wrong. A warning shown in the red
 * strip would say the preparation failed when it succeeded, and a "Try again"
 * would re-run a preparation that would reach the same answer.
 *
 * So they get their own line, beside that one, and the Render button is
 * untouched — see the note on blocksRender at the bottom.
 *
 * ── Why this is a module and not a function in the screen ──────────────────
 * Same reason as design-status: these rules decide what the user is told about
 * work that happened somewhere else, this app has jest but no React Native
 * renderer, and importing a screen pulls in the whole RN tree and fails.
 */

/**
 * A finding, as backend-sls writes it onto the design document.
 *
 * ⚠️ Mirrors trendlymodels.DesignAudioFinding, which mirrors hfaudio.Finding.
 * Every field is optional on the wire, because `omitempty` means a finding
 * with no clip count simply has no `clips` key — and because designs prepared
 * before this shipped carry nothing at all.
 */
export interface DesignAudioFinding {
    /** "clipping" | "mix_inverted", and whatever the backend adds next. */
    code?: string;
    /** The film's own id for the track — the `#id` on its clip. */
    elementId?: string;
    /** That track's kind as the film records it: voice, music, sound. */
    kind?: string;
    /** The asset path that was measured. */
    file?: string;
    /** One sentence, written by the backend. This is what gets shown. */
    message?: string;
    /** Where in the FILM to listen, in seconds. */
    atS?: number;

    /** How many samples clipped. */
    clips?: number;
    /** The measured true peak, in dBTP. */
    truePeakDbtp?: number;
    /** This track's integrated loudness, in LUFS. */
    lufs?: number;
    /** The track it was compared against, for an inverted mix. */
    againstElementId?: string;
    againstLufs?: number;
}

/** The shape these rules need. The studio's own Design type satisfies it. */
export interface DesignAudioFields {
    audioFindings?: DesignAudioFinding[];
    /**
     * When the verb last listened, in epoch ms.
     *
     * ⚠️ Load-bearing. "No findings" and "never measured" are different
     * answers, and without this a film the gate never reached would read as a
     * clean one. The backend writes the timestamp even when it finds nothing.
     */
    audioCheckedAt?: number;
}

export const AUDIO_CODE_CLIPPING = "clipping";
export const AUDIO_CODE_MIX_INVERTED = "mix_inverted";

/** Whether the sound of this film has been measured at all. */
export const audioWasChecked = (d: DesignAudioFields | null | undefined): boolean =>
    (d?.audioCheckedAt ?? 0) > 0;

/**
 * The findings worth showing, cleaned up.
 *
 * Findings with no message are dropped rather than rendered as an empty row:
 * the message is the whole payload for a person, and the numbers beside it are
 * there so the app can group and sort rather than so it can compose a
 * sentence of its own. A code the app has never heard of is KEPT — the backend
 * owns this vocabulary, and a new kind of finding should reach the user on the
 * day the backend ships it rather than on the day the app catches up.
 */
export function audioFindings(d: DesignAudioFields | null | undefined): DesignAudioFinding[] {
    return (d?.audioFindings ?? []).filter((f) => !!f?.message?.trim());
}

/** Whether there is anything to say about this film's sound. */
export const hasAudioWarnings = (d: DesignAudioFields | null | undefined): boolean =>
    audioFindings(d).length > 0;

/** Whether any track on this film is distorting. */
export const hasAudioClipping = (d: DesignAudioFields | null | undefined): boolean =>
    audioFindings(d).some((f) => f.code === AUDIO_CODE_CLIPPING);

export interface AudioNotice {
    /** The headline: one short line for the strip. */
    title: string;
    /** One line per finding, in the order the backend ranked them. */
    lines: string[];
}

/**
 * The strip's contents, or null when there is nothing to say.
 *
 * The title counts rather than summarises, because the lines underneath carry
 * the detail and a summary that disagreed with them would be the only part the
 * user remembered. "Two things will sound wrong" over two sentences naming
 * them is honest; "Your audio needs work" is not.
 */
export function audioNotice(d: DesignAudioFields | null | undefined): AudioNotice | null {
    const findings = audioFindings(d);
    if (findings.length === 0) return null;
    return {
        title:
            findings.length === 1
                ? "One thing will sound wrong"
                : `${findings.length} things will sound wrong`,
        lines: findings.map((f) => f.message!.trim()),
    };
}

/**
 * Whether a sound warning should stop the user rendering. It should not.
 *
 * ── The decision, and why it went this way ─────────────────────────────────
 * A clipping voiceover is the strongest case for blocking: it is measured, not
 * judged, and it is audible on any speaker. It still does not block, for two
 * reasons.
 *
 * The user often cannot fix it. The voice came from a provider, and "re-record
 * it quieter" is not something they can do from this screen — so a block would
 * leave them with a film they can see, can hear, and cannot have.
 *
 * And the mix finding has a threshold in it (2 LU of headroom). A gate that
 * refuses work on a number somebody chose will be wrong about somebody's film,
 * and the first time it is, the user learns that the studio lies. A warning
 * that is occasionally wrong costs a shrug; a block that is occasionally wrong
 * costs the product.
 *
 * So: pre-empt, don't punish. The warning sits above the composer, where the
 * user reads it before they press Render, and Render keeps working.
 *
 * This constant exists so the decision is written down in the place the
 * question will be asked again, rather than being inferable only from the
 * absence of a check.
 */
export const AUDIO_WARNINGS_BLOCK_RENDER = false;
