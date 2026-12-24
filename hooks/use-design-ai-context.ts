import { useCallback, useEffect, useState } from "react";

import { HttpWrapper } from "@/shared-libs/utils/http-wrapper";
import { parseDesignAiContext, type DesignAiContext } from "@/utils/ai-context/parse";

export type { AiContextBlock, DesignAiContext } from "@/utils/ai-context/parse";

/**
 * What the design chat is told about this film and the content it is for.
 *
 * ── Why this is fetched and not assembled here ──────────────────────────
 * This screen holds the design document and could build a plausible
 * summary of it without a round trip. It would be a SECOND opinion: right
 * until the system prompt changes and nobody updates it, and wrong in the
 * way that is hardest to catch, because a confident list of the wrong
 * things looks exactly like a confident list of the right ones. The panel
 * exists to be trusted, so the bytes come from the prompt's own functions.
 *
 * Re-read when the design changes, not on every message: the brief is
 * built from the saved design and content, so a turn of conversation does
 * not alter it. A film the assistant has just rewritten does — hence
 * `reload`, which the studio calls when the project is written.
 */
export function useDesignAiContext(brandId?: string | null, designId?: string | null) {
    const [context, setContext] = useState<DesignAiContext | null>(null);
    const [loading, setLoading] = useState(false);

    const load = useCallback(async (): Promise<void> => {
        if (!brandId || !designId) {
            setContext(null);
            return;
        }
        setLoading(true);
        try {
            const res = await HttpWrapper.fetch(
                `/api/ai/brands/${brandId}/designs/${designId}/context`,
            );
            if (!res.ok) {
                // Silent on purpose. This is an ambient affordance, not an
                // action the user took: a red banner because a panel nobody
                // opened could not load is worse than the panel being absent.
                setContext(null);
                return;
            }
            setContext(parseDesignAiContext(await res.json()));
        } catch {
            setContext(null);
        } finally {
            setLoading(false);
        }
    }, [brandId, designId]);

    useEffect(() => {
        void load();
    }, [load]);

    return { context, loading, reload: load };
}
