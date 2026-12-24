/**
 * The shape both halves of the shell integration must have.
 *
 * ── Why this is worth a file ────────────────────────────────────────────────
 * `@/utils/studio-shell` resolves to `index.web.ts` in the web bundle and
 * `index.ts` everywhere else, and TypeScript only ever checks callers against
 * the second one. So an export added to the web half and forgotten in the
 * native half compiles perfectly and then crashes on a phone with "undefined
 * is not a function" — which is precisely the class of break that
 * platform-resolved modules are supposed to prevent, not cause.
 *
 * Each half asserts itself against this at the bottom of the file, so the
 * drift is a compile error in the half that drifted.
 */
export interface StudioShell {
  isStudioShell(): boolean;
  studioHandoffPending(): boolean;
  studioHandoff: Promise<void>;
  notifyStudioOnboarded(): void;
  askStudioToOpen(page: string): void;
  askStudioToOpenDesign(designId: string): Promise<boolean>;
  onStudioNavigate(fn: (path: string) => void): () => void;
}
