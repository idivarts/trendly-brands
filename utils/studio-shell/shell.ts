import type { StudioShell } from "./contract";

/**
 * Trendly Studio shell integration — the native build's half, which does
 * nothing.
 *
 * The desktop app loads some of this app's screens in a view inside its own
 * window. On web that needs a handful of behaviours: recognise that we are
 * embedded, trade the hand-off ticket for a session, and leave the sidebar and
 * header to the host. None of it can happen on iOS or Android, and several of
 * the pieces (`window.location`, `history.replaceState`, `navigator.userAgent`)
 * do not exist there at all.
 *
 * So the whole thing is platform-resolved rather than branched. Metro picks
 * `index.web.ts` for the web bundle and this file everywhere else, which means
 * a shared screen can call these functions unconditionally and the native
 * bundle never contains a line of DOM code — not even behind a `Platform.OS`
 * check that a bundler cannot see through.
 */

/** Is this page running inside the Trendly Studio desktop window? */
export function isStudioShell(): boolean {
  return false;
}

/**
 * Is a session hand-off still in flight?
 *
 * True only between the page loading with a ticket and that ticket being
 * redeemed. Routing waits on it, because the alternative is bouncing to the
 * sign-in screen a quarter of a second before the session arrives.
 */
export function studioHandoffPending(): boolean {
  return false;
}

/**
 * Settles when the hand-off has finished, either way.
 *
 * Already settled here: there is never a hand-off on a phone.
 */
export const studioHandoff: Promise<void> = Promise.resolve();

/** Tell the host that a brand now exists, so it can re-read the brand list. */
export function notifyStudioOnboarded(): void {
  /* no host to tell */
}

/** Ask the host to open one of its own screens. */
export function askStudioToOpen(_page: string): void {
  /* no host to ask */
}

/**
 * Ask the host to open a design in its native studio.
 *
 * False here, always and immediately: there is no host, so the caller
 * navigates to this app's own design screen — which on a phone is the only
 * design screen there is.
 */
export function askStudioToOpenDesign(_designId: string): Promise<boolean> {
  return Promise.resolve(false);
}

// Both halves must present the same surface; see contract.ts for why the
// compiler cannot tell on its own.
const _contract: StudioShell = {
  isStudioShell,
  studioHandoffPending,
  studioHandoff,
  notifyStudioOnboarded,
  askStudioToOpen,
  askStudioToOpenDesign,
  onStudioNavigate,
};
void _contract;

/**
 * Never fires off the web: there is no host window to ask.
 *
 * Present so callers compile and so the unsubscribe they store is real.
 */
export function onStudioNavigate(_fn: (path: string) => void): () => void {
  return () => {};
}
