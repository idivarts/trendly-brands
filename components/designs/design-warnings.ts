/**
 * What Hyperframes' gate said about a film it did NOT refuse, in the user's
 * terms.
 *
 * ── Why these need a line of their own ─────────────────────────────────────
 * The gate raises errors and warnings on the same film. An error stops the
 * render and arrives as `renderError`, which design-status.ts turns into the
 * red strip. The warnings arrived nowhere: the worker logged them and moved
 * on. So "the avatar clip is 4.08s in a 6s slot" — which means the last two
 * seconds of a talking head are a frozen frame — reached CloudWatch and not
 * the person who would have fixed it.
 *
 * They cannot go in the red strip. design-status.ts answers "what is happening
 * to this design, and did it work", every state it reports is busy or bad, and
 * the strip it drives carries a "Try again". These are neither: the film is
 * finished, it renders, and something about it is worth a second look. Shown
 * as a failure they would say the render broke when it succeeded, and a "Try
 * again" would re-run a gate that would reach the same answer.
 *
 * ── Why this is a module and not a function in the screen ──────────────────
 * Same reason as design-status: these rules decide what the user is told about
 * work that happened somewhere else, this app has jest but no React Native
 * renderer, and importing a screen pulls in the whole RN tree and fails.
 */

/**
 * The shape these rules need. The studio's own Design type satisfies it.
 *
 * ⚠️ Mirrors trendlymodels.Design — `checkWarnings` / `checkedPrefix`, written
 * by the render worker on both its success paths. Every field is optional on
 * the wire: `omitempty` means a clean film has no `checkWarnings` key at all,
 * and designs rendered before this shipped carry neither.
 */
export interface DesignCheckFields {
    /** One sentence per finding, in the order the checker ranked them. */
    checkWarnings?: string[];
    /**
     * Which revision of the project those sentences describe.
     *
     * ⚠️ Load-bearing, and the reason this module is not a one-line `.map`.
     * Every edit allocates a new revision with a new prefix, and the gate has
     * not run on it — so warnings kept from the previous one would be advice
     * about a film that has since been rewritten, indistinguishable from
     * advice about the film on screen. The backend will not write the warnings
     * without it.
     */
    checkedPrefix?: string;
    /** Where the film's project currently lives. The comparison's other half. */
    projectPrefix?: string;
}

/**
 * Whether the warnings on this document describe the film as it is now.
 *
 * Absent on both sides counts as NOT checked, rather than as a match of two
 * empty strings — a design with no project has nothing for the gate to have
 * looked at.
 */
export const checkIsCurrent = (d: DesignCheckFields | null | undefined): boolean =>
    !!d?.checkedPrefix && d.checkedPrefix === d.projectPrefix;

/**
 * The warnings worth showing, or none.
 *
 * Blank lines are dropped rather than rendered as an empty row. Lines are NOT
 * deduplicated or re-ordered here: the worker already did both, with the
 * findings in front of it, and a second opinion in the app would be free to
 * disagree with the one the backend logged.
 */
export function checkWarnings(d: DesignCheckFields | null | undefined): string[] {
    if (!checkIsCurrent(d)) return [];
    return (d?.checkWarnings ?? []).filter((w) => !!w?.trim()).map((w) => w.trim());
}

/** Whether there is anything to say about this film that the gate let through. */
export const hasCheckWarnings = (d: DesignCheckFields | null | undefined): boolean =>
    checkWarnings(d).length > 0;

export interface CheckNotice {
    /** The headline: one short line for the strip. */
    title: string;
    /** One line per finding, in the order the backend ranked them. */
    lines: string[];
    /**
     * Whether the lines should start hidden behind the title.
     *
     * ── Why a routine film does not get a wall of text ────────────────────
     * A film that passes the gate still commonly carries five or six notes —
     * a contrast ratio sampled mid-fade, two structures that would be happier
     * as subcompositions, a line the voice never reads. Printed in full they
     * are a permanent block above the composer, in the narrow column that IS
     * the conversation, pushing the thread the user is reading off screen.
     * A banner that is always open is a banner nobody reads.
     *
     * So the count is always visible and the sentences are one tap away. A
     * single finding is not worth a tap: there is nothing to summarise, and
     * hiding one sentence behind a title that counts it is a worse version of
     * printing it.
     */
    foldable: boolean;
}

/**
 * The strip's contents, or null when there is nothing to say.
 *
 * The title counts rather than summarises: the lines underneath carry the
 * detail, and a summary that disagreed with them would be the only part the
 * user remembered. "Three things worth a look" over three sentences naming
 * them is honest; "Your film needs work" is not.
 *
 * It says "worth a look" and not "wrong". These passed the gate — the film
 * renders and plays — and a film whose only finding is a contrast ratio
 * measured mid-fade is a film with nothing wrong with it at all.
 */
export function checkNotice(d: DesignCheckFields | null | undefined): CheckNotice | null {
    const lines = checkWarnings(d);
    if (lines.length === 0) return null;
    return {
        title: lines.length === 1 ? "One thing worth a look" : `${lines.length} things worth a look`,
        lines,
        foldable: lines.length > 1,
    };
}

/**
 * Whether a gate warning should stop the user rendering. It should not.
 *
 * ── The decision, and why it went this way ─────────────────────────────────
 * The gate ALREADY decided. Everything here is something it saw and chose not
 * to refuse the film over — including, by name, the contrast reading that used
 * to refuse it. Re-blocking in the app would overturn that from the one place
 * with the least information about the film.
 *
 * It would also be wrong often. A contrast ratio sampled while a lower third
 * is 7% opaque measures the text against the video behind it and reports
 * 1.5:1 for a panel that settles at 3.7:1 — the finding is real, the complaint
 * is not. The user is the one who can tell those apart, by looking.
 *
 * So: pre-empt, don't punish. The warning sits above the composer, where it is
 * read before Render is pressed, and Render keeps working.
 *
 * This constant exists so the decision is written down in the place the
 * question will be asked again, rather than being inferable only from the
 * absence of a check.
 */
export const CHECK_WARNINGS_BLOCK_RENDER = false;
