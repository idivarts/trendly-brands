import { canAccessNav } from "@/constants/Access";
import { useAuthContext } from "@/contexts";
import { useBrandContext } from "@/contexts/brand-context.provider";
import { useMemo } from "react";
import { Platform } from "react-native";
import { buildHubs, gateHubs, type Hub, type HubKey } from "./menu-hubs";

export { HUB_ROUTES } from "./menu-hubs";
export type { Hub, HubKey, Item, ItemGroup } from "./menu-hubs";

/**
 * The brand menu's hubs, already gated by the member's team privileges.
 *
 * Shared by the menu drawer (one card per hub) and by the four hub screens
 * (the items themselves). One definition is the point: an item added in
 * `menu-hubs.ts` appears in the drawer and on its page without a second edit,
 * and `canAccessNav` runs over it exactly once.
 */
export const useMenuHubs = (): Hub[] => {
    const { hasFeature, hasPrivilege, isIndiaBased } = useBrandContext();
    const { manager } = useAuthContext();

    return useMemo<Hub[]>(
        () =>
            gateHubs(
                buildHubs({ isAdmin: !!manager?.isAdmin, platform: Platform.OS }),
                (href) => canAccessNav(href, hasFeature, hasPrivilege)
            ),
        [isIndiaBased, manager?.isAdmin, hasFeature, hasPrivilege]
    );
};

/** The single hub a hub screen is for, or undefined when it is gated away. */
export const useMenuHub = (key: HubKey): Hub | undefined => {
    const hubs = useMenuHubs();
    return useMemo(() => hubs.find((h) => h.key === key), [hubs, key]);
};
