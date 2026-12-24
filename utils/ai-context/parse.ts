/** One named part of what the design chat was told. Mirrors the backend. */
export interface AiContextBlock {
    key: string;
    title: string;
    body: string;
}

export interface DesignAiContext {
    blocks: AiContextBlock[];
    /** The content this film belongs to, or "" when it stands on its own. */
    contentId: string;
}

/**
 * Reads the context endpoint's answer, keeping only blocks that can be shown.
 *
 * ── Why this is defensive about a response we wrote ─────────────────────
 * A desktop build outlives the backend it was shipped against — it is a
 * downloaded app, not a page that reloads — so this parses a shape that may
 * be months older or newer than the code reading it. A block with no body
 * would render as a heading over nothing, which reads as "the assistant was
 * told this and it is empty"; dropping it is the honest outcome. And a
 * blocks array that is not an array at all must not take the panel down,
 * because the panel is drawn in a corner of a screen whose real job is
 * editing a film.
 */
export function parseDesignAiContext(data: unknown): DesignAiContext {
    const o = (typeof data === "object" && data !== null ? data : {}) as Record<string, unknown>;
    const raw = Array.isArray(o["blocks"]) ? (o["blocks"] as unknown[]) : [];
    const blocks: AiContextBlock[] = [];
    for (const item of raw) {
        if (typeof item !== "object" || item === null) continue;
        const b = item as Record<string, unknown>;
        const body = typeof b["body"] === "string" ? b["body"].trim() : "";
        if (body === "") continue;
        blocks.push({
            key: typeof b["key"] === "string" && b["key"] !== "" ? b["key"] : String(blocks.length),
            // A block with no title still has something to show, so it gets a
            // neutral one rather than being dropped with its body.
            title: typeof b["title"] === "string" && b["title"] !== "" ? b["title"] : "Context",
            body,
        });
    }
    return {
        blocks,
        contentId: typeof o["contentId"] === "string" ? o["contentId"] : "",
    };
}

/*
 * What a block is called in one line, for the chip.
 *
 * The chip has to answer one question — "does it know about THAT?" —
 * before anyone opens it. "Context attached" does not answer it, and
 * neither does a label that names the film while the brand kit is in
 * there too: a user who cannot see the kit named assumes it is missing
 * and starts pasting their colours into the prompt.
 *
 * A key with no phrase here is simply not named. That makes the label
 * incomplete rather than wrong, which is the right way for it to fail:
 * the blocks themselves are one tap away and always complete.
 *
 * Kept in step with the desktop's copy in apps/desktop/src/shared/
 * aiContext.ts — same keys, same words, two renderers.
 */
const BLOCK_PHRASE: Record<string, string> = {
    film: "this film",
    content: "the content it is for",
    designSystem: "your brand kit",
};

/** "a", "a and b", "a, b, and c" — the chip's label, from its blocks. */
export function contextLabel(context: DesignAiContext | null): string {
    if (context === null) return "";
    const parts = context.blocks
        .map((b) => BLOCK_PHRASE[b.key])
        .filter((p): p is string => !!p);
    if (parts.length === 0) return "Knows about this film";
    if (parts.length === 1) return `Knows ${parts[0]}`;
    if (parts.length === 2) return `Knows ${parts[0]} and ${parts[1]}`;
    return `Knows ${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
}
