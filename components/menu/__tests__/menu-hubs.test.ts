import {
    buildHubs,
    gateHubs,
    HUB_ROUTES,
    type Hub,
    type HubKey,
} from "../menu-hubs";

const allow = () => true;
const deny = () => false;
const keys = (hubs: Hub[]) => hubs.map((h) => h.key);
const itemIds = (hub: Hub) => hub.groups.flatMap((g) => g.items.map((i) => i.id));
const find = (hubs: Hub[], key: HubKey) => hubs.find((h) => h.key === key);

const webAdmin = { isAdmin: true, platform: "web" };
const webMember = { isAdmin: false, platform: "web" };

describe("buildHubs", () => {
    it("orders the hubs the way the drawer stacks its cards", () => {
        expect(keys(buildHubs(webAdmin))).toEqual([
            "manage",
            "grow",
            "influencer",
            "admin",
        ]);
    });

    it("marks Admin Portal invisible for a non-admin, and leaves the rest alone", () => {
        const hubs = buildHubs(webMember);
        expect(find(hubs, "admin")!.visible).toBe(false);
        expect(
            hubs.filter((h) => h.key !== "admin").every((h) => h.visible)
        ).toBe(true);
    });

    it("offers Settings only off the web, where the screen exists", () => {
        expect(itemIds(find(buildHubs(webAdmin), "manage")!)).not.toContain("settings");
        expect(
            itemIds(find(buildHubs({ isAdmin: true, platform: "ios" }), "manage")!)
        ).toContain("settings");
        expect(
            itemIds(find(buildHubs({ isAdmin: true, platform: "android" }), "manage")!)
        ).toContain("settings");
    });

    it("points every hub at its own page", () => {
        for (const hub of buildHubs(webAdmin)) {
            expect(hub.href).toBe(HUB_ROUTES[hub.key]);
        }
    });

    it("gives every HubKey a route", () => {
        const routes = Object.values(HUB_ROUTES);
        expect(new Set(routes).size).toBe(routes.length);
        expect(routes.every((r) => typeof r === "string" && r.startsWith("/"))).toBe(true);
    });
});

describe("gateHubs", () => {
    it("keeps everything when every route is permitted", () => {
        const hubs = buildHubs(webAdmin);
        expect(keys(gateHubs(hubs, allow))).toEqual(keys(hubs));
    });

    it("hides a hub once its last item is gated away", () => {
        // Grow is one group, so denying its routes leaves it with nothing and
        // the drawer must not show a card that opens an empty page.
        const grow = find(buildHubs(webAdmin), "grow")!;
        const growHrefs = new Set(
            grow.groups.flatMap((g) => g.items.map((i) => String(i.href)))
        );
        const gated = gateHubs(buildHubs(webAdmin), (href) => !growHrefs.has(href));
        expect(keys(gated)).not.toContain("grow");
        expect(keys(gated)).toEqual(["manage", "influencer", "admin"]);
    });

    it("drops an emptied group but keeps the hub when another group survives", () => {
        // Influencer Led Campaigns has three groups; deny only Programs.
        const programs = new Set(["/affiliate-purchase", "/partnership-ads"]);
        const hub = find(
            gateHubs(buildHubs(webAdmin), (href) => !programs.has(href)),
            "influencer"
        )!;
        expect(hub.groups.map((g) => g.title)).toEqual(["Discovery", "Execution"]);
        expect(itemIds(hub)).not.toContain("affiliate-purchase");
    });

    it("keeps a mixed hub alive on its surviving items", () => {
        // Manage Brand spans brand_admin and social_accounts: a member with
        // only one of them still gets a Manage Brand card.
        const hub = find(
            gateHubs(buildHubs(webAdmin), (href) => href === "/connected-accounts"),
            "manage"
        )!;
        expect(itemIds(hub)).toEqual(["connected-accounts"]);
    });

    it("returns nothing when the member can reach nothing", () => {
        expect(gateHubs(buildHubs(webAdmin), deny)).toEqual([]);
    });

    it("never resurrects a hub that was already invisible", () => {
        expect(keys(gateHubs(buildHubs(webMember), allow))).not.toContain("admin");
    });

    it("leaves the input untouched", () => {
        const hubs = buildHubs(webAdmin);
        const before = JSON.stringify(hubs.map((h) => h.groups.map((g) => g.items.length)));
        gateHubs(hubs, (href) => href === "/members");
        expect(
            JSON.stringify(hubs.map((h) => h.groups.map((g) => g.items.length)))
        ).toBe(before);
    });
});
