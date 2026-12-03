/**
 * Which model lane each chat surface runs on.
 *
 * ── Why this is its own file ──────────────────────────────────────────────
 * It lived in `use-ai-chat.ts`, which imports Firebase and AsyncStorage at
 * module load and therefore cannot be imported by a test in this repo. So the
 * one function here that is a RULE rather than a hook sits on its own, with no
 * imports, and `use-ai-chat` re-exports it. Same reason `studio-panes.ts` and
 * `media-lane.ts` exist beside their components.
 *
 * ⚠️ THIS HAS A TWIN: `TaskForModule` in
 * backend-sls/internal/trendlyapis/ai/design_studio_chat.go. The two have
 * disagreed before, and the symptom is the worst kind — the backend resolves
 * to the first model the task allows, so a surface on the wrong lane is
 * silently served a different model while the dropdown goes on naming the one
 * the user picked. Nothing fails; the answers just get worse.
 */

/**
 * The task a module's chat resolves its model from.
 *
 * "design" is Design Studio's own module and the ONLY one on the design lane.
 * A studio chat IS a chat, so "chat" is the obvious guess and the wrong one:
 * it would silently drop the studio from Claude Opus 4.8 (which the design
 * task leads with) to Gemini Flash (which chat leads with).
 *
 * "content" was on the design lane too, while the content chat drove the v2
 * HTML design editor. It designs nothing now — a film is written in Design
 * Studio — so it takes the chat lane with every other planner surface.
 */
export function taskForModule(module: string): string {
    return module === "design" ? "design" : "chat";
}
