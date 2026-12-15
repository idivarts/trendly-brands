/**
 * Giving a design a name nobody had to type.
 *
 * ── Why this is a module and not two inline expressions ───────────────────
 * The studio's list is BRAND-WIDE. Every film a brand has ever made is in one
 * list, so a name is the only thing that tells two of them apart — and both
 * places that create a design were leaving a constant behind:
 *
 *   "Design for this post"  — every film made from a post, identically
 *   "Untitled design"       — every film made in the studio, identically
 *
 * A column of twenty identical rows is not a list. Both callers now derive a
 * name from text they already have (the post's title, or the first thing the
 * user asked the AI for), which is the same problem twice and therefore one
 * function, tested once.
 */

/** Long enough to tell two films apart, short enough for one line of a row. */
export const MAX_DESIGN_NAME = 60;

/**
 * The names that mean "nobody has named this".
 *
 * Compared case-insensitively and trimmed. Both strings shipped as literals,
 * so films carrying them already exist and renaming one on its first prompt
 * is a feature rather than a surprise.
 */
const PLACEHOLDERS = new Set(["untitled design", "design for this post", "untitled", ""]);

/** Whether a design still has a name the system chose rather than a person. */
export function isPlaceholderName(name: string | null | undefined): boolean {
    return PLACEHOLDERS.has((name ?? "").trim().toLowerCase());
}

/**
 * A design name derived from free text — a post's title, or a brief.
 *
 * Returns the fallback when the text carries nothing usable, so a caller can
 * always use the result and never has to branch.
 */
export function designNameFromText(text: string | null | undefined, fallback: string): string {
    const cleaned = tidy(text ?? "");
    if (!cleaned) return fallback;
    return truncateOnWord(cleaned, MAX_DESIGN_NAME);
}

/**
 * ⚠️ Duplicate-suffix stripping, which looks like over-reach and is not.
 * Duplicating a post is how people start a variant, and the title that comes
 * with it is "… (Copy) (Copy)". Carried into a design name — already capped
 * at 60 characters — the suffixes are what survive the truncation while the
 * words that distinguish the film are what get cut.
 */
function tidy(text: string): string {
    return text
        .replace(/\s*\((?:copy|duplicate)(?:\s+\d+)?\)\s*$/gi, "")
        .replace(/\s*\((?:copy|duplicate)(?:\s+\d+)?\)\s*$/gi, "")
        // Newlines are common in a brief and never wanted in a row's label.
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * The shortest cut that still says which film this is. Below it, a word
 * boundary is worse than cutting mid-word: "I…" names nothing.
 *
 * ⚠️ An ABSOLUTE floor, not a fraction of the cap. It was `max / 2` first,
 * and that threw away good boundaries — a title ending in one long word cut
 * through the middle of it even though a clean break existed at 21
 * characters, because 21 is under half of 60. What matters is whether the
 * result is informative, which is a property of the words kept, not of the
 * limit they are measured against.
 */
const MIN_WORD_CUT = 16;

/**
 * Cut at a word boundary, with an ellipsis, rather than mid-word.
 *
 * No ellipsis when the text fits — a name that always ends in "…" reads as
 * truncated even when it is whole.
 */
function truncateOnWord(text: string, max: number): string {
    if (text.length <= max) return text;
    // One short of the cap leaves room for the ellipsis.
    const head = text.slice(0, max - 1);
    const lastSpace = head.lastIndexOf(" ");
    // A single word longer than the cap has no boundary to cut on; cutting it
    // mid-word still beats a row that pushes everything else off the line.
    const body = lastSpace >= MIN_WORD_CUT ? head.slice(0, lastSpace) : head;
    return `${body.replace(/[\s,.;:—-]+$/, "")}…`;
}
