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
