/**
 * The parsing behind the Trendly Studio shell integration, with no DOM in it.
 *
 * Separated from `index.web.ts` for one reason: that file does its work in
 * module initialisation, reading and rewriting `window.location`, which is
 * exactly the shape a test cannot get at. The decisions worth being sure about
 * — what counts as a ticket, what counts as the shell, what the address looks
 * like afterwards — are string in, string out, and live here.
 *
 * Safe to import from either platform: nothing here touches a browser global.
 */

/** Matches the product token the desktop appends to the view's user agent. */
const UA_MARKER = /\bTrendlyStudio\/\d+/;

/**
 * The hand-off ticket in a URL fragment, or null.
 *
 * A fragment, not a query string: a fragment is sent to no server and appears
 * in no Referer header, so the ticket stays out of access logs. This accepts
 * the hash with or without its leading `#`, and tolerates other fragment
 * parameters around it.
 */
export function ticketFromHash(hash: string): string | null {
  const m = /(?:^|[#&])handoff=([^&]*)/.exec(hash);
  if (m === null || !m[1]) return null;
  try {
    const decoded = decodeURIComponent(m[1]);
    return decoded === "" ? null : decoded;
  } catch {
    // A ticket that will not decode is still the only ticket we were given;
    // the server is the one that decides whether it is real.
    return m[1];
  }
}

/**
 * Is this page being shown inside the desktop window?
 *
 * BOTH halves are required, and the reason is not belt-and-braces. The query
 * parameter is something anyone can type, and what this unlocks is an app with
 * its own navigation hidden — so a link someone was sent must not be able to
 * arrange that. The user agent alone would be true in the desktop's ordinary
 * browser window as well, where the chrome should stay.
 */
export function isShellRequest(search: string, userAgent: string): boolean {
  let flagged: boolean;
  try {
    flagged = new URLSearchParams(search).get("shell") === "studio";
  } catch {
    flagged = false;
  }
  return flagged && UA_MARKER.test(userAgent);
}

/**
 * The address with the fragment dropped, for the rewrite that follows.
 *
 * The query is kept: `?shell=studio` is how a reload still knows where it is.
 */
export function addressWithoutTicket(pathname: string, search: string): string {
  return `${pathname}${search}`;
}

/**
 * Is this posted message the host saying it has taken a design?
 *
 * The host answers an `open-design` with a `crossing` carrying the same id,
 * which is how this app knows it may skip navigating to its own design
 * screen. Three checks, and the third is the one worth having a test for:
 * two presses can be in flight at once, and an acknowledgement for the
 * other design is not permission to stop here — stopping on it would leave
 * the second press dead, and a dead press gets pressed again, and every
 * press of that card can create another design.
 */
export function isCrossingAck(data: unknown, designId: string): boolean {
  if (typeof data !== "object" || data === null) return false;
  const m = data as Record<string, unknown>;
  return m["tag"] === "trendly-studio" && m["type"] === "crossing" && m["designId"] === designId;
}
