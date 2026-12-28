import { isStudioShell } from "@/utils/studio-shell/shell";
import { Tabs } from "expo-router";
import React from "react";

import { useClientOnlyValue } from "@/components/useClientOnlyValue";
import { useInboxUnread } from "@/contexts/inbox-unread-context.provider";
import { useBreakpoints } from "@/hooks";
import Colors from "@/shared-uis/constants/Colors";
import {
    faCalendarDays,
    faFileLines,
    faFilm,
    faInbox,
    faPenRuler,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

// Icon + label band. The bar is this plus its vertical padding, so on a device
// with no system inset it still measures the original 70.
const BAR_CONTENT_HEIGHT = 58;
const BAR_TOP_PADDING = 6;
const BAR_BOTTOM_PADDING = 6;

const TabLayout = () => {
    const { xl } = useBreakpoints();
    const theme = useTheme();
    const { unreadConversations } = useInboxUnread();
    // The tab bar sits flush against the bottom of the window on both platforms
    // (Android is edge-to-edge under targetSdk 35; iOS has the home indicator),
    // so it has to reserve insets.bottom itself. React Navigation would do that,
    // but only when tabBarStyle carries no numeric `height` — and a
    // paddingBottom here overwrites the one it applies. So we fold it in.
    //
    // The inset REPLACES the bar's own 6pt breathing room, it does not stack on
    // top of it: BAR_CONTENT_HEIGHT + TOP_PADDING + 6 is the full bar on a
    // device with no inset, and the inset only ever substitutes for that last 6.
    const insets = useSafeAreaInsets();
    const bottomPadding = Math.max(insets.bottom, BAR_BOTTOM_PADDING);

    return (
        <Tabs
            backBehavior="history"
            screenOptions={{
                tabBarActiveTintColor: Colors(theme).primary,
                tabBarInactiveTintColor: Colors(theme).text,
                headerShown: useClientOnlyValue(false, true),
                tabBarShowLabel: true,
                tabBarHideOnKeyboard: true,
                tabBarStyle: {
                    /*
                     * Hidden in the Trendly Studio window at ANY width.
                     *
                     * `xl` is 1024, and the desktop window gives this view the
                     * space left beside its own 248px sidebar — so a window
                     * under about 1272px wide drops the view below the
                     * breakpoint and the bar comes back, inside a shell whose
                     * sidebar already lists Strategy, Calendar, Content and
                     * Inbox. Two navigations for the same four screens, one
                     * inside the other, and only on smaller windows, which is
                     * the kind of thing that gets reported as "the layout
                     * breaks when I resize".
                     */
                    display: xl || isStudioShell() ? "none" : "flex",
                    paddingHorizontal: 12,
                    paddingTop: BAR_TOP_PADDING,
                    paddingBottom: bottomPadding,
                    height: BAR_CONTENT_HEIGHT + BAR_TOP_PADDING + bottomPadding,
                    borderTopWidth: 1,
                    borderTopColor: Colors(theme).border,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: -1 },
                    shadowOpacity: 0.05,
                    shadowRadius: 4,
                    backgroundColor: Colors(theme).background,
                },
                headerTitleAlign: "left",
                headerTitleStyle: {
                    fontSize: 22,
                    fontWeight: "600",
                },
                headerStyle: {
                    backgroundColor: Colors(theme).background,
                    borderBottomWidth: 1,
                    borderBottomColor: Colors(theme).border,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowOpacity: 0.05,
                    shadowRadius: 4,
                },
            }}
        >
            {/* Tab 1: Content Strategy (index) */}
            <Tabs.Screen
                name="(content)/content-strategies/index"
                options={{
                    title: "Strategy",
                    headerShown: false,
                    tabBarIcon: ({ color, focused }) => (
                        <FontAwesomeIcon
                            color={color}
                            icon={faPenRuler}
                            size={22}
                        />
                    ),
                }}
            />

            {/* Hidden: content-strategies detail route. On mobile this is a
                focused, full-screen editing surface — hide the bottom tab bar
                entirely so the floating "Push to Calendar" CTA owns the bottom.
                (On xl the tab bar is already hidden via screenOptions.) */}
            <Tabs.Screen
                name="(content)/content-strategies/[strategyId]"
                options={{
                    tabBarItemStyle: { display: "none" },
                    tabBarStyle: { display: "none" },
                    headerShown: false,
                }}
                getId={({ params }) => params?.strategyId as string}
            />

            {/* Tab 2: Content Calendar */}
            <Tabs.Screen
                name="(content)/content-calendar"
                options={{
                    title: "Calendar",
                    headerShown: false,
                    tabBarIcon: ({ color, focused }) => (
                        <FontAwesomeIcon
                            color={color}
                            icon={faCalendarDays}
                            size={22}
                        />
                    ),
                }}
            />

            {/* Tab 3 (center): Content — the contents list. */}
            <Tabs.Screen
                name="(content)/contents/index"
                options={{
                    title: "Content",
                    headerShown: false,
                    tabBarIcon: ({ color, focused }) => (
                        <FontAwesomeIcon
                            color={color}
                            icon={faFileLines}
                            size={22}
                        />
                    ),
                }}
            />

            {/* Tab 4: Design — the design studio shelf. Replaces the old
                "My Brand" tab, whose menu is now a drawer reachable from every
                header, so the fifth slot goes to something you make things
                with rather than a way to navigate. */}
            <Tabs.Screen
                name="designs"
                options={{
                    title: "Design",
                    headerShown: false,
                    tabBarIcon: ({ color, focused }) => (
                        <FontAwesomeIcon
                            color={color}
                            icon={faFilm}
                            size={22}
                        />
                    ),
                }}
            />

            {/* Hidden: a single design. Like the strategy detail route this is a
                focused, full-screen surface with its own bottom-anchored UI, so
                the bottom tab bar comes off entirely. It has to live in THIS
                navigator rather than (secondary): /designs and /designs/:id are
                one URL subtree, and splitting them across two navigators is how
                "back from the studio lands nowhere" happens. */}
            <Tabs.Screen
                name="designs/[designId]"
                options={{
                    tabBarItemStyle: { display: "none" },
                    tabBarStyle: { display: "none" },
                    headerShown: false,
                }}
                getId={({ params }) => params?.designId as string}
            />

            {/* Tab 5: Inbox — unified messages & comments */}
            <Tabs.Screen
                name="inbox"
                options={{
                    title: "Inbox",
                    headerShown: false,
                    tabBarBadge: unreadConversations > 0 ? unreadConversations : undefined,
                    tabBarBadgeStyle: {
                        backgroundColor: Colors(theme).red,
                        color: Colors(theme).white,
                    },
                    tabBarIcon: ({ color, focused }) => (
                        <FontAwesomeIcon
                            color={color}
                            icon={faInbox}
                            size={22}
                        />
                    ),
                }}
            />

            {/* Hidden: content detail (not in tab bar) */}
            <Tabs.Screen
                name="(content)/contents/[contentId]"
                options={{
                    tabBarItemStyle: { display: "none" },
                    headerShown: false,
                }}
                getId={({ params }) => params?.contentId as string}
            />

            {/* Hidden: gallery-only content library pages (triple-dot menu) */}
            <Tabs.Screen
                name="(content)/contents/scheduled"
                options={{ tabBarItemStyle: { display: "none" }, headerShown: false }}
            />
            <Tabs.Screen
                name="(content)/contents/posted"
                options={{ tabBarItemStyle: { display: "none" }, headerShown: false }}
            />
            <Tabs.Screen
                name="(content)/contents/archived"
                options={{ tabBarItemStyle: { display: "none" }, headerShown: false }}
            />
            <Tabs.Screen
                name="(content)/contents/needs-attention"
                options={{ tabBarItemStyle: { display: "none" }, headerShown: false }}
            />
        </Tabs>
    );
};

export default TabLayout;
