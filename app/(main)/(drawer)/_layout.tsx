import AccountLockedBanner from "@/components/billing/AccountLockedBanner";
import RestoreConflictModal from "@/components/billing/RestoreConflictModal";
import DrawerMenuContent from "@/components/drawer-layout/DrawerMenuContent";
import MenuDrawer from "@/components/menu/MenuDrawer";
import {
    SidebarCollapsedProvider,
    useSidebarCollapsed,
} from "@/components/drawer-layout/sidebar-collapsed-context";
import { InboxUnreadProvider } from "@/contexts/inbox-unread-context.provider";
import { MenuDrawerProvider } from "@/contexts/menu-drawer-context.provider";
import OTAUpdateGate from "@/contexts/ota-update-gate";
import { useBreakpoints } from "@/hooks";
import { BrandProtectedScreen } from "@/layouts/protected";
import CustomDrawerWrapper from "@/shared-uis/components/CustomDrawer";
import { isStudioShell } from "@/utils/studio-shell/shell";
import { Stack } from "expo-router";
import React from "react";

const EXPANDED_WIDTH = 280;
const COLLAPSED_WIDTH = 56;
// Kept in sync with SUB_DRAWER_WIDTH in DrawerMenuContentWeb.tsx
const SUB_DRAWER_WIDTH = 248;

const DrawerLayoutInner = () => {
    const { xl, width: screenWidth } = useBreakpoints();
    const { isCollapsed, subDrawerOpen } = useSidebarCollapsed();
    /*
     * Inside the Trendly Studio desktop window the host draws the navigation.
     *
     * Two sidebars, one inside the other, with the inner one listing screens
     * the outer one already lists. So the drawer is left out entirely and the
     * screen fills the view the host gave it — the protected gate, the locked
     * banner and the restore modal all stay, because they are the screen's
     * own behaviour rather than chrome.
     *
     * Always false in the native bundle: `isStudioShell` is resolved per
     * platform and the phone build gets the half that returns false, so this
     * branch is not reachable there and contains no DOM code.
     */
    const bare = isStudioShell();

    if (bare) {
        return (
            <BrandProtectedScreen>
                <AccountLockedBanner />
                <RestoreConflictModal />
                <Stack screenOptions={{ headerShown: false }} />
            </BrandProtectedScreen>
        );
    }

    const drawerWidth = xl
        ? isCollapsed
            ? subDrawerOpen
                ? COLLAPSED_WIDTH + SUB_DRAWER_WIDTH
                : COLLAPSED_WIDTH
            : EXPANDED_WIDTH
        : screenWidth * 0.75;

    return (
        <BrandProtectedScreen>
            <CustomDrawerWrapper
                DrawerContent={<DrawerMenuContent />}
                isFixed={xl}
                drawerWidth={drawerWidth}
            >
                <AccountLockedBanner />
                <RestoreConflictModal />
                <Stack screenOptions={{ headerShown: false }} />
            </CustomDrawerWrapper>
            {/* A sibling of the wrapper, not one of its children: that puts it
                in the same stacking context as the brand-switcher drawer, so
                "menu below switcher, both above the tab bar" is a pair of
                zIndex values rather than a guess about nesting. Mounted once
                here rather than per screen — one open/close state for the five
                headers that trigger it, and it outlives the navigation it
                starts. Renders null on xl. */}
            <MenuDrawer />
            <OTAUpdateGate />
        </BrandProtectedScreen>
    );
};

const DrawerLayout = () => (
    <SidebarCollapsedProvider>
        <InboxUnreadProvider>
            <MenuDrawerProvider>
                <DrawerLayoutInner />
            </MenuDrawerProvider>
        </InboxUnreadProvider>
    </SidebarCollapsedProvider>
);

export default DrawerLayout;
