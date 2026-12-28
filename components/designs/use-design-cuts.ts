/**
 * The chip row's data: `GET /api/design/brands/:b/designs/:d/cuts`.
 *
 * ── Why a separate read from the design itself ────────────────────────────
 * The design document carries `cuts` and `exports` already, so this screen
 * could assemble the row from what it has. It deliberately does not: the state
 * on a chip is DERIVED — a cut rendered from a revision the design has since
 * moved off reads "stale", which the stored `renderStatus` cannot know — and
 * the Export offer is a function of the design AND the post it is linked to,
 * which this screen never reads. Two studios draw this row; one answer, from
 * one place, is what keeps them saying the same thing.
 *
 * The exports still come off the design document, because that is where they
 * are and the row does not carry URLs.
 */
import { HttpWrapper } from "@/shared-libs/utils/http-wrapper";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DesignCutsAnswer } from "./design-cuts";

export interface UseDesignCuts {
    /** The row as the backend last answered, or null before the first read. */
    cuts: DesignCutsAnswer | null;
    /** True while a create is in flight. */
    creating: boolean;
    /** Re-read the row. Called after a render starts and after a project edit. */
    reload: () => Promise<void>;
    /**
     * Create one cut per platform, and RENDER NOTHING.
     *
     * Resolves with the keys actually created — empty on a second press, which
     * is not a failure: the state the user asked for is the state they have.
     * Resolves null when the call failed, so the caller can say so rather than
     * reporting a creation that did not happen.
     */
    createCuts: (platforms?: string[]) => Promise<string[] | null>;
}

export function useDesignCuts(
    brandId: string | undefined,
    designId: string | undefined,
    /**
     * Whatever marks the revision on screen — the studio passes the project
     * prefix, the content page the pointer's `updatedAt`. Only its CHANGING
     * matters: the row is re-read when the film changes, because staleness is
     * "rendered from a prefix the design has moved off", so an edit is exactly
     * what turns a rendered chip into a stale one.
     */
    revision?: string
): UseDesignCuts {
    const [cuts, setCuts] = useState<DesignCutsAnswer | null>(null);
    const [creating, setCreating] = useState(false);
    // So an answer that lands after the screen has moved to another design is
    // dropped rather than drawn over the new one's row.
    const forRef = useRef<string>("");

    const reload = useCallback(async () => {
        if (!brandId || !designId) return;
        const token = `${brandId}/${designId}`;
        forRef.current = token;
        try {
            const res = await HttpWrapper.fetch(
                `/api/design/brands/${brandId}/designs/${designId}/cuts`,
                { method: "GET" }
            );
            const data = (await res.json()) as DesignCutsAnswer;
            if (forRef.current === token && data) setCuts(data);
        } catch {
            /* A failed read leaves the last row on screen. An empty row would
               say "this design has no cuts", which is a different claim from
               "we could not read them" and the wrong one to make by accident. */
        }
    }, [brandId, designId]);

    useEffect(() => {
        void reload();
    }, [reload, revision]);

    const createCuts = useCallback(
        async (platforms?: string[]) => {
            if (!brandId || !designId || creating) return null;
            setCreating(true);
            try {
                const res = await HttpWrapper.fetch(
                    `/api/design/brands/${brandId}/designs/${designId}/cuts`,
                    {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(platforms && platforms.length > 0 ? { platforms } : {}),
                    }
                );
                const data = (await res.json()) as DesignCutsAnswer;
                // The answer IS the new row — the handler re-reads the document
                // rather than reporting its idea of it — so there is nothing to
                // refetch here.
                if (data) setCuts(data);
                return Array.isArray(data?.created) ? data.created : [];
            } catch {
                return null;
            } finally {
                setCreating(false);
            }
        },
        [brandId, designId, creating]
    );

    return { cuts, creating, reload, createCuts };
}
