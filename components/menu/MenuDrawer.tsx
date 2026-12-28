import { fs, lh } from "@/constants/Typography";
import { useAuthContext } from "@/contexts";
import { useBrandContext } from "@/contexts/brand-context.provider";
import { useMenuDrawer } from "@/contexts/menu-drawer-context.provider";
import { useOrganizationContext } from "@/contexts/organization-context.provider";
import { useBreakpoints } from "@/hooks";
import { track } from "@/shared-libs/utils/analytics";
import { OpenDrawerSubject } from "@/shared-uis/components/CustomDrawer";
import ImageComponent from "@/shared-uis/components/image-component";
import Toaster from "@/shared-uis/components/toaster/Toaster";
import Colors from "@/shared-uis/constants/Colors";
import { truncateText } from "@/utils/text";
import { imageUrl } from "@/utils/url";
import { faCopy } from "@fortawesome/free-regular-svg-icons";
import {
    faBell,
    faBuilding,
    faChevronDown,
    faChevronRight,
    faComment,
    faPenToSquare,
    faWandMagicSparkles,
    faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme, type Theme } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { Href, useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
    Animated,
    BackHandler,
    Image,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, View } from "../theme/Themed";
import Button from "../ui/button";
import { useMenuHubs, type Hub } from "./use-menu-hubs";

const OPEN_MS = 240;
const CLOSE_MS = 200;

/**
 * The brand menu, as a drawer over the tab shell.
 *
 * It used to be the fifth tab — a whole screen you navigated to, which meant
 * the menu competed with the five things the app is actually for, and getting
 * back out of it cost a tab press. As a drawer it overlays whatever you were
 * doing and leaves it there.
 *
 * Mounted once, in the (drawer) layout, rather than per screen: one instance
 * means one open/close state for the five headers that trigger it, and
 * sitting above the navigator is what lets it cover the bottom tab bar
 * instead of being clipped by it.
 *
 * Renders nothing on xl — the fixed sidebar is already this menu there.
 */
const MenuDrawer: React.FC = () => {
    const { open, closeDrawer } = useMenuDrawer();
    const theme = useTheme();
    const colors = Colors(theme);
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const { xl, width } = useBreakpoints();
    const { selectedBrand, brands } = useBrandContext();
    const { manager } = useAuthContext();
    const { organizations } = useOrganizationContext();
    const hubs = useMenuHubs();

    // Capped so the drawer stays a drawer on a tablet in portrait instead of
    // becoming a near-full-screen sheet with a sliver of backdrop.
    const drawerWidth = Math.min(Math.round(width * 0.86), 360);
    const styles = useStyles(theme, drawerWidth, insets.top, insets.bottom);

    const slideAnim = useRef(new Animated.Value(0)).current;
    // Kept mounted for the length of the closing slide — unmounting on the
    // state change alone makes the drawer vanish instead of leave.
    const [mounted, setMounted] = useState(open);

    useEffect(() => {
        if (open) {
            setMounted(true);
            Animated.timing(slideAnim, {
                toValue: 1,
                duration: OPEN_MS,
                useNativeDriver: true,
            }).start();
            return;
        }
        Animated.timing(slideAnim, {
            toValue: 0,
            duration: CLOSE_MS,
            useNativeDriver: true,
        }).start(({ finished }) => {
            if (finished) setMounted(false);
        });
    }, [open, slideAnim]);

    // Android hardware back closes the drawer rather than leaving the screen
    // underneath it.
    useEffect(() => {
        if (!open || Platform.OS !== "android") return;
        const sub = BackHandler.addEventListener("hardwareBackPress", () => {
            closeDrawer();
            return true;
        });
        return () => sub.remove();
    }, [open, closeDrawer]);

    // The org the active brand belongs to (used when the user has a single org).
    const currentOrg = useMemo(
        () => organizations.find((o) => o.id === selectedBrand?.organizationId),
        [organizations, selectedBrand?.organizationId]
    );
    // Only surface the org *listing* when the user actually belongs to >1 org.
    // With a single org, tapping the row jumps straight to that org's detail.
    const hasMultipleOrgs = organizations.length > 1;
    const singleOrgId = (currentOrg ?? organizations[0])?.id;
    const orgRowTarget: Href =
        hasMultipleOrgs || !singleOrgId
            ? "/organizations"
            : { pathname: "/organizations/[orgId]", params: { orgId: singleOrgId } };

    /**
     * Every menu row and org row goes through here, which is why one call
     * covers the whole mobile menu — present and future entries alike.
     *
     * `locked` is reported BEFORE bailing out: a tap on a plan-gated row is
     * the strongest intent signal in the menu, and it used to produce nothing
     * because a locked row had no onPress at all.
     */
    const navigate = (href: Href, locked = false) => {
        track("menu_item_clicked", {
            item: String(href),
            surface: "menu_mobile",
            locked,
        });
        if (locked) return;
        closeDrawer();
        // @ts-ignore — Href union is wider than the typed routes
        router.push(href);
    };

    const openHub = (hub: Hub) => {
        // Opening a hub is intent in its own right — the user is browsing for
        // a capability before any item is picked, and often without picking one.
        track("menu_hub_opened", { hub: hub.key });
        closeDrawer();
        // @ts-ignore — Href union is wider than the typed routes
        router.push(hub.href);
    };

    /**
     * Brand switching still belongs to the left drawer, which lists the
     * brands and owns "Create New Brand". This one steps out of the way
     * first: two drawers on screen at once reads as a glitch rather than a
     * transition.
     */
    const switchBrand = () => {
        closeDrawer();
        setTimeout(() => OpenDrawerSubject.next(true), CLOSE_MS);
    };

    const copyBrandId = async () => {
        if (!selectedBrand?.id) return;
        try {
            if (Platform.OS === "web" && navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(selectedBrand.id);
            } else {
                await Clipboard.setStringAsync(selectedBrand.id);
            }
            Toaster.success(
                "Brand ID copied!",
                "Share this with customer support if asked for"
            );
        } catch {
            Toaster.error("Failed to copy Brand ID");
        }
    };

    if (xl || !mounted) return null;

    const translateX = slideAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [drawerWidth, 0],
    });

    return (
        <View style={styles.overlay} pointerEvents={open ? "auto" : "none"}>
            <Animated.View style={[styles.backdrop, { opacity: slideAnim }]}>
                <Pressable
                    style={styles.backdropPress}
                    onPress={closeDrawer}
                    accessibilityRole="button"
                    accessibilityLabel="Close menu"
                />
            </Animated.View>

            <Animated.View style={[styles.drawer, { transform: [{ translateX }] }]}>
                <View style={styles.header}>
                    <Pressable
                        onPress={switchBrand}
                        style={styles.brandTitleRow}
                        accessibilityRole="button"
                        accessibilityLabel="Switch brand"
                    >
                        <Text style={styles.brandTitle} numberOfLines={1}>
                            {selectedBrand?.name ?? "My Brand"}
                        </Text>
                        {brands.length > 1 && (
                            <FontAwesomeIcon
                                color={colors.text}
                                icon={faChevronDown}
                                size={13}
                                style={styles.chevronIcon}
                            />
                        )}
                    </Pressable>
                    <Pressable
                        onPress={copyBrandId}
                        style={styles.iconButton}
                        accessibilityLabel="Copy Brand ID"
                        accessibilityRole="button"
                    >
                        <FontAwesomeIcon icon={faCopy} size={15} color={colors.text} />
                    </Pressable>
                    <Pressable
                        onPress={closeDrawer}
                        style={styles.iconButton}
                        accessibilityLabel="Close menu"
                        accessibilityRole="button"
                    >
                        <FontAwesomeIcon icon={faXmark} size={17} color={colors.text} />
                    </Pressable>
                </View>

                <ScrollView
                    style={styles.body}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >
                    <View style={styles.brandCard}>
                        <View style={styles.brandCardTop}>
                            <Image
                                source={imageUrl(selectedBrand?.image)}
                                style={styles.avatarBrandImage}
                            />
                            <View style={styles.brandInfo}>
                                <Text style={styles.brandName} numberOfLines={1}>
                                    {selectedBrand?.name}
                                </Text>
                                {selectedBrand?.profile?.about && (
                                    <Text style={styles.brandAbout} numberOfLines={2}>
                                        {truncateText(selectedBrand?.profile?.about, 90)}
                                    </Text>
                                )}
                            </View>
                        </View>
                        <Button
                            mode="contained"
                            style={styles.menuButton}
                            icon={() => (
                                <FontAwesomeIcon
                                    icon={faPenToSquare}
                                    size={14}
                                    color={colors.white}
                                />
                            )}
                            onPress={() => navigate("/brand-profile")}
                        >
                            Edit Brand
                        </Button>
                    </View>

                    {/* Quick actions. "AI Chat" matches the web drawer, where
                        "Playground" is now the SECTION holding both AI surfaces
                        rather than the name of the chat itself. Design is not
                        here any more — it is a tab of its own. */}
                    <View style={styles.quickRow}>
                        <QuickChip
                            icon={faWandMagicSparkles}
                            label="AI Chat"
                            theme={theme}
                            onPress={() => navigate("/playground")}
                        />
                        <QuickChip
                            icon={faComment}
                            label="Messages"
                            theme={theme}
                            onPress={() => navigate("/messages")}
                        />
                        <QuickChip
                            icon={faBell}
                            label="Alerts"
                            theme={theme}
                            onPress={() => navigate("/notifications")}
                        />
                    </View>

                    <View style={styles.hubGrid}>
                        {hubs.map((hub) => (
                            <HubCard
                                key={hub.key}
                                hub={hub}
                                theme={theme}
                                onPress={() => openHub(hub)}
                            />
                        ))}
                    </View>

                    {/* Organization row — links to the listing only when the user
                        has more than one org; otherwise jumps straight to theirs. */}
                    <Pressable
                        onPress={() => navigate(orgRowTarget)}
                        style={({ pressed }) => [
                            styles.orgRow,
                            pressed && styles.rowPressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel={hasMultipleOrgs ? "Organizations" : "Organization"}
                    >
                        <View style={styles.orgIcon}>
                            <FontAwesomeIcon
                                icon={faBuilding}
                                size={18}
                                color={colors.primary}
                            />
                        </View>
                        <View style={styles.orgText}>
                            <Text style={styles.orgTitle}>
                                {hasMultipleOrgs ? "Organizations" : "Organization"}
                            </Text>
                            <Text style={styles.orgSubtitle} numberOfLines={1}>
                                {hasMultipleOrgs
                                    ? "Switch or manage your organizations"
                                    : currentOrg?.name ?? "Manage your organization"}
                            </Text>
                        </View>
                        <FontAwesomeIcon
                            icon={faChevronRight}
                            size={14}
                            color={colors.textSecondary}
                        />
                    </Pressable>

                    {/* The account itself, last — it was the avatar in the old
                        menu page's header, which a drawer has no room for. */}
                    <Pressable
                        onPress={() => navigate("/profile")}
                        style={({ pressed }) => [
                            styles.profileRow,
                            pressed && styles.rowPressed,
                        ]}
                        accessibilityRole="button"
                        accessibilityLabel="Open profile"
                    >
                        <ImageComponent
                            url={manager?.profileImage || ""}
                            initials={manager?.name}
                            shape="circle"
                            size="small"
                            altText="Profile"
                            style={styles.profileAvatar}
                        />
                        <View style={styles.orgText}>
                            <Text style={styles.orgTitle} numberOfLines={1}>
                                {manager?.name ?? "Your profile"}
                            </Text>
                            <Text style={styles.orgSubtitle} numberOfLines={1}>
                                View and edit your profile
                            </Text>
                        </View>
                        <FontAwesomeIcon
                            icon={faChevronRight}
                            size={14}
                            color={colors.textSecondary}
                        />
                    </Pressable>
                </ScrollView>
            </Animated.View>
        </View>
    );
};

// ─── Sub-components ──────────────────────────────────────────────────────────

const QuickChip: React.FC<{
    icon: any;
    label: string;
    theme: Theme;
    onPress: () => void;
}> = ({ icon, label, theme, onPress }) => {
    const styles = useChipStyles(theme);
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.quickChip, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={label}
        >
            <FontAwesomeIcon icon={icon} size={18} color={Colors(theme).primary} />
            <Text style={styles.quickChipText}>{label}</Text>
        </Pressable>
    );
};

const HubCard: React.FC<{ hub: Hub; theme: Theme; onPress: () => void }> = ({
    hub,
    theme,
    onPress,
}) => {
    const styles = useChipStyles(theme);
    const colors = Colors(theme);
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.hubCard, pressed && styles.hubCardPressed]}
            accessibilityRole="button"
            accessibilityLabel={`${hub.title}. ${hub.subtitle}`}
        >
            <LinearGradient
                colors={[colors.primary, colors.primaryMid]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.hubIcon}
            >
                <FontAwesomeIcon icon={hub.icon} size={20} color={colors.white} />
            </LinearGradient>
            <View style={styles.hubText}>
                <Text style={styles.hubTitle} numberOfLines={1}>
                    {hub.title}
                </Text>
                <Text style={styles.hubSubtitle} numberOfLines={1}>
                    {hub.subtitle}
                </Text>
            </View>
            <FontAwesomeIcon
                icon={faChevronRight}
                size={14}
                color={colors.textSecondary}
            />
        </Pressable>
    );
};

export default MenuDrawer;

// ─── Styles ──────────────────────────────────────────────────────────────────

const useStyles = (
    theme: Theme,
    drawerWidth: number,
    topInset: number,
    bottomInset: number
) => {
    const colors = Colors(theme);
    return useMemo(
        () =>
            StyleSheet.create({
                overlay: {
                    ...StyleSheet.absoluteFillObject,
                    flexDirection: "row",
                    justifyContent: "flex-end",
                    // Above the page headers and the bottom tab bar, one below
                    // the brand-switcher drawer's 9999: the two are never open
                    // together, and this ordering means a mistake shows the
                    // switcher rather than hiding it behind a dead overlay.
                    zIndex: 9998,
                    backgroundColor: "transparent",
                },
                backdrop: {
                    flex: 1,
                    backgroundColor: colors.backdrop,
                },
                backdropPress: {
                    flex: 1,
                },
                drawer: {
                    width: drawerWidth,
                    backgroundColor: colors.modalBackground,
                    // Cast toward the page it overlays, instead of an edge border.
                    shadowColor: "#000",
                    shadowOffset: { width: -8, height: 0 },
                    shadowRadius: 24,
                    shadowOpacity: 0.18,
                    elevation: 16,
                },
                header: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 16,
                    paddingTop: 14 + topInset,
                    paddingBottom: 14,
                    backgroundColor: colors.modalBackground,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 3 },
                    shadowRadius: 8,
                    shadowOpacity: 0.06,
                    elevation: 2,
                    zIndex: 1,
                },
                brandTitleRow: {
                    flex: 1,
                    flexDirection: "row",
                    alignItems: "center",
                    minWidth: 0,
                },
                brandTitle: {
                    flexShrink: 1,
                    fontSize: fs(19),
                    fontWeight: "700",
                    letterSpacing: -0.3,
                    color: colors.text,
                },
                chevronIcon: {
                    marginLeft: 6,
                },
                iconButton: {
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.tag,
                },
                body: {
                    flex: 1,
                },
                scrollContent: {
                    paddingHorizontal: 16,
                    paddingTop: 14,
                    paddingBottom: 20 + bottomInset,
                    gap: 18,
                },
                // ── Brand card ────────────────────────────────────────────
                brandCard: {
                    gap: 14,
                    backgroundColor: colors.card,
                    borderRadius: 16,
                    padding: 16,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                },
                brandCardTop: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    backgroundColor: "transparent",
                },
                brandInfo: {
                    flex: 1,
                    gap: 4,
                    backgroundColor: "transparent",
                },
                brandName: {
                    fontSize: fs(18),
                    fontWeight: "700",
                    letterSpacing: -0.3,
                    color: colors.text,
                },
                brandAbout: {
                    fontSize: fs(13),
                    lineHeight: lh(18),
                    color: colors.textSecondary,
                },
                avatarBrandImage: {
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.primary,
                    width: 56,
                    height: 56,
                    borderRadius: 14,
                },
                menuButton: {
                    backgroundColor: colors.primary,
                },
                // ── Quick chips row ───────────────────────────────────────
                quickRow: {
                    flexDirection: "row",
                    gap: 10,
                },
                // ── Hub cards ─────────────────────────────────────────────
                hubGrid: {
                    gap: 12,
                },
                // ── Organization / profile rows ───────────────────────────
                orgRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    backgroundColor: colors.tag,
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 14,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 3,
                    shadowOpacity: 0.04,
                    elevation: 1,
                },
                profileRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    backgroundColor: colors.tag,
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 3,
                    shadowOpacity: 0.04,
                    elevation: 1,
                },
                rowPressed: {
                    opacity: 0.85,
                },
                orgIcon: {
                    width: 42,
                    height: 42,
                    borderRadius: 12,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.card,
                },
                profileAvatar: {
                    width: 40,
                    height: 40,
                },
                orgText: {
                    flex: 1,
                    gap: 2,
                    backgroundColor: "transparent",
                },
                orgTitle: {
                    fontSize: fs(15),
                    fontWeight: "600",
                    color: colors.text,
                    letterSpacing: -0.1,
                },
                orgSubtitle: {
                    fontSize: fs(12),
                    color: colors.textSecondary,
                },
            }),
        [colors, drawerWidth, topInset, bottomInset]
    );
};

const useChipStyles = (theme: Theme) => {
    const colors = Colors(theme);
    return useMemo(
        () =>
            StyleSheet.create({
                quickChip: {
                    flex: 1,
                    backgroundColor: colors.tag,
                    borderRadius: 14,
                    paddingVertical: 14,
                    paddingHorizontal: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 3,
                    shadowOpacity: 0.04,
                    elevation: 1,
                },
                pressed: {
                    opacity: 0.7,
                },
                quickChipText: {
                    fontSize: fs(12),
                    fontWeight: "600",
                    color: colors.text,
                },
                hubCard: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 14,
                    backgroundColor: colors.card,
                    borderRadius: 16,
                    paddingHorizontal: 14,
                    paddingVertical: 14,
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 2 },
                    shadowRadius: 8,
                    shadowOpacity: 0.07,
                    elevation: 3,
                },
                hubCardPressed: {
                    opacity: 0.85,
                },
                hubIcon: {
                    width: 44,
                    height: 44,
                    borderRadius: 14,
                    alignItems: "center",
                    justifyContent: "center",
                    shadowColor: colors.primary,
                    shadowOffset: { width: 0, height: 4 },
                    shadowRadius: 10,
                    shadowOpacity: 0.3,
                    elevation: 4,
                },
                hubText: {
                    flex: 1,
                    gap: 2,
                    // Themed <View> defaults its background to `background`
                    // (pure black in dark mode); keep it transparent so the card
                    // surface shows through instead of a black box behind text.
                    backgroundColor: "transparent",
                },
                hubTitle: {
                    fontSize: fs(16),
                    fontWeight: "700",
                    color: colors.text,
                    letterSpacing: -0.2,
                },
                hubSubtitle: {
                    fontSize: fs(12),
                    color: colors.textSecondary,
                },
            }),
        [colors]
    );
};
