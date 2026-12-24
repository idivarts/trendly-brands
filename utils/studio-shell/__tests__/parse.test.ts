import {
  addressWithoutTicket,
  isCrossingAck,
  isShellRequest,
  ticketFromHash,
} from "@/utils/studio-shell/parse";

const UA_SHELL =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 TrendlyStudio/1";
const UA_PLAIN =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

describe("ticketFromHash", () => {
  it("reads the ticket out of a fragment", () => {
    expect(ticketFromHash("#handoff=abc123")).toBe("abc123");
    expect(ticketFromHash("handoff=abc123")).toBe("abc123");
  });

  it("finds it among other fragment parameters", () => {
    expect(ticketFromHash("#tab=plan&handoff=abc123")).toBe("abc123");
    expect(ticketFromHash("#handoff=abc123&tab=plan")).toBe("abc123");
  });

  it("decodes it, since the desktop encodes it", () => {
    expect(ticketFromHash("#handoff=ab%2Fc%2B1")).toBe("ab/c+1");
  });

  it("returns null when there is none", () => {
    expect(ticketFromHash("")).toBeNull();
    expect(ticketFromHash("#")).toBeNull();
    expect(ticketFromHash("#tab=plan")).toBeNull();
    expect(ticketFromHash("#handoff=")).toBeNull();
  });

  it("does not match a parameter that merely ends in handoff", () => {
    expect(ticketFromHash("#nothandoff=abc123")).toBeNull();
  });

  it("keeps a ticket that will not decode rather than dropping it", () => {
    // The server decides what is real; a lone % is not our call to refuse.
    expect(ticketFromHash("#handoff=ab%zz")).toBe("ab%zz");
  });
});

describe("isShellRequest", () => {
  it("is true only with both the marker and the parameter", () => {
    expect(isShellRequest("?shell=studio", UA_SHELL)).toBe(true);
  });

  it("refuses the parameter on its own, which anyone could send", () => {
    expect(isShellRequest("?shell=studio", UA_PLAIN)).toBe(false);
  });

  it("refuses the user agent on its own, so the desktop's own browser keeps its chrome", () => {
    expect(isShellRequest("", UA_SHELL)).toBe(false);
    expect(isShellRequest("?shell=browser", UA_SHELL)).toBe(false);
  });

  it("reads the parameter among others", () => {
    expect(isShellRequest("?utm_source=x&shell=studio", UA_SHELL)).toBe(true);
  });

  it("does not take a near-miss marker", () => {
    expect(isShellRequest("?shell=studio", `${UA_PLAIN} TrendlyStudio`)).toBe(false);
    expect(isShellRequest("?shell=studio", `${UA_PLAIN} NotTrendlyStudio/1`)).toBe(false);
  });
});

describe("addressWithoutTicket", () => {
  it("drops the fragment and keeps the query", () => {
    expect(addressWithoutTicket("/billing", "?shell=studio")).toBe("/billing?shell=studio");
  });

  it("copes with no query at all", () => {
    expect(addressWithoutTicket("/billing", "")).toBe("/billing");
  });
});

describe("isCrossingAck", () => {
  it("accepts the host's answer for the design that was asked about", () => {
    expect(isCrossingAck({ tag: "trendly-studio", type: "crossing", designId: "ABC" }, "ABC")).toBe(
      true,
    );
  });

  /*
   * The check that matters. Two presses can be in flight, and stopping on
   * the wrong design's acknowledgement leaves the second press dead — and
   * a dead press of that card gets pressed again, and every press can
   * create another design.
   */
  it("refuses an answer about a different design", () => {
    expect(isCrossingAck({ tag: "trendly-studio", type: "crossing", designId: "XYZ" }, "ABC")).toBe(
      false,
    );
  });

  it("refuses anything that is not ours, or not this verb", () => {
    expect(isCrossingAck({ tag: "someone-else", type: "crossing", designId: "ABC" }, "ABC")).toBe(
      false,
    );
    expect(isCrossingAck({ tag: "trendly-studio", type: "navigate", path: "/x" }, "ABC")).toBe(
      false,
    );
    expect(isCrossingAck(null, "ABC")).toBe(false);
    expect(isCrossingAck("crossing", "ABC")).toBe(false);
  });
});
