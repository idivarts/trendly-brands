import {
    faAddressCard,
    faArrowTrendUp,
    faBriefcase,
    faBullhorn,
    faBullseye,
    faChartLine,
    faComment,
    faCreditCard,
    faDiagramProject,
    faEye,
    faFileLines,
    faGears,
    faGem,
    faHandshake,
    faPalette,
    faPeopleGroup,
    faShareNodes,
    faStar,
    faTriangleExclamation,
    faUsers,
    faUserShield,
} from "@fortawesome/free-solid-svg-icons";
import type { Href } from "expo-router";

// ─── Types ───────────────────────────────────────────────────────────────────

export type HubKey = "grow" | "influencer" | "manage" | "admin";

export interface Item {
    id: string;
    icon: any;
    title: string;
    href: Href;
    /** Lock reason — when present, item renders disabled with this hint. */
    locked?: string;
    /** Pro lock — shows an upgrade pill instead of disabled hint. */
    pro?: boolean;
}

export interface ItemGroup {
    title?: string;
    items: Item[];
}

export interface Hub {
    key: HubKey;
    icon: any;
    title: string;
    subtitle: string;
    /** Hidden entirely when false. */
    visible: boolean;
    groups: ItemGroup[];
    /** The standalone screen this hub's items live on. */
    href: Href;
}

/**
 * Where each hub's own page lives. The drawer pushes these; the pages read
 * their hub back out of the same definitions, so a route and a hub cannot
 * drift apart — there is one place that says which is which.
 */
export const HUB_ROUTES: Record<HubKey, Href> = {
    manage: "/manage-brand",
    grow: "/grow",
    influencer: "/influencer-campaigns",
    admin: "/admin-portal",
};

export interface BuildHubsOptions {
    /** Reveals the Admin Portal hub. */
    isAdmin: boolean;
    /** `Platform.OS` — Settings is a native-only screen. */
    platform: string;
}

// ─── Definitions ─────────────────────────────────────────────────────────────

/**
 * Every hub, before access gating. Pure on purpose: it takes the two facts
 * that change its shape as arguments rather than reading contexts, so the
 * menu's structure can be asserted without a renderer.
 */
export const buildHubs = ({ isAdmin, platform }: BuildHubsOptions): Hub[] => {
    // Discover + Collaboration Requests show for everyone. For non-India the
    // Discover route renders a managed-sourcing landing (Hire Us) instead of
    // the discovery grid, so it isn't gated behind Pro there.
    const discoveryItems: Item[] = [
        { id: "discover", icon: faGem, title: "Discover Influencers", href: "/discover" },
        { id: "collaborations", icon: faStar, title: "Collaboration Requests", href: "/collaborations" },
    ];

    const executionItems: Item[] = [
        { id: "messages", icon: faComment, title: "Messages", href: "/messages" },
        { id: "contracts", icon: faFileLines, title: "Influencer Contracts", href: "/contracts" },
    ];

    const manage: Hub = {
        key: "manage",
        icon: faGears,
        title: "Manage Brand",
        subtitle: "Profile, members, accounts",
        visible: true,
        href: HUB_ROUTES.manage,
        groups: [
            {
                items: [
                    { id: "brand-profile", icon: faAddressCard, title: "Brand Profile", href: "/brand-profile" },
                    { id: "design-system", icon: faPalette, title: "Design System", href: "/design-system" },
                    { id: "connected-accounts", icon: faShareNodes, title: "Connected Accounts", href: "/connected-accounts" },
                    { id: "members", icon: faUsers, title: "Members", href: "/members" },
                    { id: "billing", icon: faCreditCard, title: "Billing", href: "/billing" as Href },
                    ...(platform !== "web"
                        ? [{ id: "settings", icon: faGears, title: "Settings", href: "/settings" as Href }]
                        : []),
                ],
            },
        ],
    };

    // Grow mirrors the web "Influencer Led Growth" sub-drawer plus the direct
    // Growth links.
    const grow: Hub = {
        key: "grow",
        icon: faArrowTrendUp,
        title: "Grow",
        subtitle: "Organic, Paid, Performance",
        visible: true,
        href: HUB_ROUTES.grow,
        groups: [
            {
                title: "Paid Growth",
                items: [
                    { id: "analytics", icon: faChartLine, title: "Reporting & Analytics", href: "/analytics" },
                    { id: "organic-growth", icon: faArrowTrendUp, title: "Organic Conversions", href: "/organic-growth" },
                    { id: "paid-growth", icon: faBullseye, title: "Paid Mediums", href: "/paid-growth" },
                    { id: "performance-marketing", icon: faChartLine, title: "Performance Marketing", href: "/performance-marketing" },
                    { id: "hire-us", icon: faBriefcase, title: "Hire Us", href: "/hire-us" },
                ],
            },
        ],
    };

    const influencer: Hub = {
        key: "influencer",
        icon: faPeopleGroup,
        title: "Influencer Led Campaigns",
        subtitle: "Influencers, campaigns, analytics",
        visible: true,
        href: HUB_ROUTES.influencer,
        groups: [
            { title: "Discovery", items: discoveryItems },
            { title: "Execution", items: executionItems },
            {
                title: "Programs",
                items: [
                    { id: "affiliate-purchase", icon: faHandshake, title: "Affiliate Purchase", href: "/affiliate-purchase" },
                    { id: "partnership-ads", icon: faBullhorn, title: "Partnership Ads", href: "/partnership-ads" },
                ],
            },
        ],
    };

    const admin: Hub = {
        key: "admin",
        icon: faUserShield,
        title: "Admin Portal",
        subtitle: "Operations, CMS, escalations",
        visible: isAdmin,
        href: HUB_ROUTES.admin,
        groups: [
            {
                title: "Operations",
                items: [
                    { id: "admin-invites", icon: faUserShield, title: "Invites Management", href: "/admin-invites" },
                    { id: "brand-crm", icon: faAddressCard, title: "Brands CRM", href: "/brand-crm" },
                ],
            },
            {
                title: "Content & Support",
                items: [
                    { id: "collaboration-cms", icon: faDiagramProject, title: "Collaboration CMS", href: "/collaboration-cms" },
                    { id: "applications", icon: faEye, title: "All Applications", href: "/applications" },
                    { id: "admin-escalations", icon: faTriangleExclamation, title: "Escalations", href: "/admin-escalations" },
                ],
            },
        ],
    };

    return [manage, grow, influencer, admin];
};

/**
 * Apply the member's team privileges: drop the items they cannot reach, then
 * the groups left empty, then the hubs left with nothing in them.
 *
 * A hub has to disappear when its last item does, or the drawer offers a card
 * that opens a blank page — and the gate has to run per *item*, because some
 * hubs mix features (Manage Brand spans brand_admin and social_accounts).
 */
export const gateHubs = (
    hubs: Hub[],
    gate: (href: string) => boolean
): Hub[] =>
    hubs
        .map((h) => {
            const groups = h.groups
                .map((g) => ({ ...g, items: g.items.filter((it) => gate(it.href as string)) }))
                .filter((g) => g.items.length > 0);
            return { ...h, groups, visible: h.visible && groups.length > 0 };
        })
        .filter((h) => h.visible);
