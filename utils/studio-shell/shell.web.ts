import { onAuthStateChanged, signInWithCustomToken } from "firebase/auth";
import { AuthApp } from "@/shared-libs/utils/firebase/auth";
import { IS_DEV } from "@/shared-libs/utils/environment";
import { addressWithoutTicket, isCrossingAck, isShellRequest, ticketFromHash } from "./parse";
import type { StudioShell } from "./contract";

/**
 * Trendly Studio shell integration — the web half.
 *
 * The desktop app loads some of these screens in a view inside its own window.
 * Three things follow from that, and all three are here because none of them
 * can exist in the native bundle.
 */

/** Same host as the shared HTTP wrapper picks. Redeem runs before auth, so it
 *  cannot go through that wrapper, which attaches a token we do not have yet. */
const API_BASE = `https://be.trendly.now${IS_DEV ? "/dev" : ""}`;

/*
 * Captured and stripped SYNCHRONOUSLY, at module load, before anything else in
 * the app runs.
 *
 * This is the whole security property, not a tidy-up. A ticket left in the
 * address is read by every analytics surface this app boots — PostHog's
 * autocapture and `$exception` both attach the current URL, and the marketing
 * pixels mount first of all — which would put a live credential in a
 * third-party store for as long as it has left to live. Stripping it here, in
 * module initialisation, means it is gone before the first of those exists.
 *
 * The redeem itself is asynchronous and happens afterwards. By then the
 * address is already clean.
 */
const captured: string | null = (() => {
  if (typeof window === "undefined") return null;
  const value = ticketFromHash(window.location.hash);
  if (value === null) return null;
  try {
    window.history.replaceState(
      null,
      "",
      addressWithoutTicket(window.location.pathname, window.location.search),
    );
  } catch {
    /* An address we cannot rewrite is still one we will not use again. */
  }
  return value;
})();

/*
 * Latched at module load, deliberately.
 *
 * The marker arrives as `?shell=studio`, and this app navigates client-side —
 * the query is gone after the first route change, which would make the chrome
 * reappear mid-session. The window is the shell for as long as the page lives,
 * so the answer is decided once.
 *
 * Both halves are required. The query parameter alone is something anybody can
 * type, and hiding an account's own navigation on a link someone sent them is
 * exactly the shape of a trick worth refusing; the user agent alone would catch
 * a design opened in the desktop's browser window.
 */
const embedded: boolean = (() => {
  if (typeof window === "undefined") return false;
  return isShellRequest(window.location.search, window.navigator.userAgent);
})();

let pending: boolean = captured !== null;

/** Is this page running inside the Trendly Studio desktop window? */
export function isStudioShell(): boolean {
  return embedded;
}

/**
 * Is a session hand-off still in flight?
 *
 * Routing waits on this. Without it the router sees no session for the quarter
 * of a second the redeem takes and bounces to the sign-in screen, which then
 * has to bounce back — losing the screen the desktop actually asked for.
 */
export function studioHandoffPending(): boolean {
  return pending;
}

/**
 * Trade the ticket for this page's own session.
 *
 * Started once, from module load, so that `studioHandoffPending()` is already
 * true for the very first render. Resolves either way: a failure leaves the
 * page signed out, which the sign-in screen then handles as it always has.
 */
export const studioHandoff: Promise<void> = (async () => {
  if (captured === null) return;
  try {
    const res = await fetch(`${API_BASE}/api/v2/web-session/redeem`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ticket: captured }),
    });
    const body = (await res.json().catch(() => ({}))) as {
      custom_token?: string;
      error?: string;
    };
    if (!res.ok || typeof body.custom_token !== "string") {
      console.warn("[studio] hand-off refused:", body.error ?? res.status);
      return;
    }
    await signInWithCustomToken(AuthApp, body.custom_token);

    /*
     * Wait for the auth state to actually LAND, not just for the sign-in call
     * to come back.
     *
     * `signInWithCustomToken` resolves before the app's own
     * `onAuthStateChanged` listener has run, so releasing the hold here left a
     * window exactly one render wide in which the router saw a settled
     * hand-off and no session — and redirected to `/lets-start`. That page is
     * a dead end: the signed-in branch of the root layout only redirects out
     * of `(auth)` and `/`, so the app then sat on the signed-out landing with
     * a perfectly good session behind it. Which is what it did: a 200 from
     * redeem, a user in Firebase, and Sign in / Sign up on the screen.
     *
     * Our listener is registered after the context's, and Firebase notifies
     * them in one synchronous batch, so by the time this resolves the
     * context's `setSession` is in the same React batch as the state this
     * unblocks. The timeout is only so a listener that never fires cannot
     * hold the window forever; the ordinary signed-out path takes over.
     */
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        stop();
        resolve();
      };
      const timer = setTimeout(done, 8000);
      const stop = onAuthStateChanged(AuthApp, (user) => {
        if (user) done();
      });
    });
  } catch (err) {
    console.warn("[studio] hand-off failed", err);
  } finally {
    pending = false;
  }
})();

/*
 * Talking back to the host.
 *
 * `postMessage` to our own window, which the host's preload is listening on.
 * Guarded by `embedded` so that nothing is posted when no host is there —
 * a page posting to itself is harmless, but a message with no listener is a
 * confusing thing to find in a console.
 *
 * Every one of these is an optimisation. The host also watches what the view
 * navigates to, so a design link works whether or not this app says a word.
 */
function post(message: Record<string, unknown>): void {
  if (!embedded || typeof window === "undefined") return;
  try {
    window.postMessage({ tag: "trendly-studio", ...message }, window.location.origin);
  } catch {
    /* Nothing here is load-bearing. */
  }
}

/** Tell the host that a brand now exists, so it can re-read the brand list. */
export function notifyStudioOnboarded(): void {
  post({ type: "onboarded" });
}

/** Ask the host to open one of its own screens. */
export function askStudioToOpen(page: string): void {
  post({ type: "open-page", id: page });
}

/**
 * How long to wait for the host to say it has the design.
 *
 * The host answers before it does any work, so in practice this is a few
 * milliseconds. The budget is generous because the cost of waiting is a
 * spinner on a card the user is already watching, while the cost of giving
 * up too early is loading the web design editor underneath the native one.
 */
const CROSSING_ACK_MS = 1000;

/**
 * Ask the host to open a design in its native studio, and say whether it
 * took it.
 *
 * True means stop here: the desktop window has switched to its own
 * "opening…" screen and is fetching the design. False means carry on and
 * navigate to this app's design screen, which is the right answer in a
 * browser, on a phone, and in a desktop build older than this message.
 *
 * Why the acknowledgement exists at all. This app used to post the message
 * AND navigate, because a lost message is a dead press — and the press had
 * already created a design, so a dead press gets pressed again and leaves
 * another one behind. The navigation made that safe, at the cost of loading
 * the heaviest screen in the app, invisibly, in parallel with the checkout
 * the user was actually waiting for; on a slow connection the two competed.
 * Waiting for an answer keeps the safety and drops the waste.
 */
export function askStudioToOpenDesign(designId: string): Promise<boolean> {
  if (!embedded || typeof window === "undefined") return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const done = (took: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(took);
    };
    const onMessage = (event: MessageEvent): void => {
      if (event.source !== window) return;
      if (!isCrossingAck(event.data, designId)) return;
      done(true);
    };
    const timer = setTimeout(() => done(false), CROSSING_ACK_MS);
    window.addEventListener("message", onMessage);
    post({ type: "open-design", designId });
  });
}

/*
 * Moving between the host's rows WITHOUT reloading this app.
 *
 * A full document load per row means a fresh bundle parse, a fresh Firebase
 * boot and a fresh hand-off every time somebody clicks Inbox — seconds of
 * spinner for a screen that is already in memory one route away. The host
 * asks us to move instead, and we move the router.
 *
 * The host needs no acknowledgement protocol for this: `router.replace` is a
 * `pushState`, which fires `did-navigate-in-page` in its view. If nothing
 * happens it falls back to loading the page properly, which is also what an
 * older build of this app gets, since it simply has no listener here.
 */
type NavigateListener = (path: string) => void;
const navigateListeners = new Set<NavigateListener>();

if (embedded && typeof window !== "undefined") {
  window.addEventListener("message", (event: MessageEvent) => {
    // Only our own window: the host's preload re-posts into this page, so
    // anything from a frame or another origin is not the host.
    if (event.source !== window) return;
    const data = event.data as { tag?: unknown; type?: unknown; path?: unknown };
    if (data?.tag !== "trendly-studio" || data.type !== "navigate") return;
    if (typeof data.path !== "string" || !data.path.startsWith("/")) return;
    for (const listener of navigateListeners) listener(data.path);
  });
}

/** Run `fn` when the host asks this app to show one of its rows. */
export function onStudioNavigate(fn: NavigateListener): () => void {
  navigateListeners.add(fn);
  return () => {
    navigateListeners.delete(fn);
  };
}

/*
 * Announce ourselves once the hand-off has settled, and say whether it left
 * us signed in.
 *
 * The host uses that to decide whether moving in place is safe: a page that
 * is signed out needs a fresh ticket, which only a real load can carry, so
 * telling it to change route would just move it between sign-in screens. A
 * build of this app that sends no flag is treated as unknown, and the host
 * loads properly — which is what it did before any of this.
 */
void studioHandoff.finally(() => {
  post({
    type: "ready",
    version: 1,
    signedIn: typeof window === "undefined" ? false : Boolean(AuthApp.currentUser),
  });
});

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
