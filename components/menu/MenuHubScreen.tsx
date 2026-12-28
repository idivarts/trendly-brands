import { fs, lh } from "@/constants/Typography";
import AppLayout from "@/layouts/app-layout";
import { track } from "@/shared-libs/utils/analytics";
import Colors from "@/shared-uis/constants/Colors";
import { faLock } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme, type Theme } from "@react-navigation/native";
import { Href, useRouter } from "expo-router";
import React, { useMemo } from "react";
import { ScrollView, StyleSheet } from "react-native";
import { Text, View } from "../theme/Themed";
import PageHeader from "../ui/page-header";
import ItemRow from "./ItemRow";
import { useMenuHub, type HubKey } from "./use-menu-hubs";

/**
 * A brand-menu hub as a screen of its own.
 *
 * The menu used to swap its own body for the hub's items and keep you on
 * /menu, which meant the hub had no address, no back button of its own and
 * no place in history. Each hub is a page now, so the four of them differ
 * only by which hub they ask for — hence one component, four one-line routes.
 */
const MenuHubScreen: React.FC<{ hubKey: HubKey }> = ({ hubKey }) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(theme);
    const router = useRouter();
    const hub = useMenuHub(hubKey);

    const navigate = (href: Href, locked = false) => {
        track("menu_item_clicked", {
            item: String(href),
            surface: "menu_mobile",
            locked,
        });
        if (locked) return;
        // @ts-ignore — Href union is wider than the typed routes
        router.push(href);
    };

    // The hub's card is hidden in the drawer when the member's team has no
    // item in it, but the URL stays typeable — and an empty scroll view reads
    // as a broken page rather than a closed door.
    if (!hub) {
        return (
            <AppLayout withWebPadding={false}>
                <PageHeader title="Not available" mobileActions="all" />
                <View style={styles.empty}>
                    <FontAwesomeIcon icon={faLock} size={26} color={colors.textSecondary} />
                    <Text style={styles.emptyTitle}>You don&apos;t have access to this</Text>
                    <Text style={styles.emptyBody}>
                        Your team doesn&apos;t include any of the tools on this page. A brand
                        admin can change that from Members.
                    </Text>
                </View>
            </AppLayout>
        );
    }

    return (
        <AppLayout withWebPadding={false}>
            <PageHeader
                title={hub.title}
                subtitle={hub.subtitle}
                mobileActions="all"
            />
            <AppLayout withWebPadding={true}>
                <ScrollView
                    style={styles.container}
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                >
                    {hub.groups.map((group, gi) => (
                        <View key={`${hub.key}-g-${gi}`} style={styles.group}>
                            {group.title && <Text style={styles.groupTitle}>{group.title}</Text>}
                            <View style={styles.groupItems}>
                                {group.items.map((item) => (
                                    <ItemRow
                                        key={item.id}
                                        item={item}
                                        onPress={() => navigate(item.href, !!item.locked)}
                                    />
                                ))}
                            </View>
                        </View>
                    ))}
                </ScrollView>
            </AppLayout>
        </AppLayout>
    );
};

export default MenuHubScreen;

// ─── Styles ──────────────────────────────────────────────────────────────────

const useStyles = (theme: Theme) => {
    const colors = Colors(theme);
    return useMemo(
        () =>
            StyleSheet.create({
                container: {
                    flex: 1,
                },
                scrollContent: {
                    paddingHorizontal: 20,
                    paddingTop: 12,
                    paddingBottom: 28,
                    gap: 16,
                },
                group: {
                    gap: 6,
                },
                groupTitle: {
                    fontSize: fs(11),
                    fontWeight: "700",
                    textTransform: "uppercase",
                    letterSpacing: 0.9,
                    color: colors.textSecondary,
                    paddingHorizontal: 4,
                },
                groupItems: {
                    backgroundColor: colors.card,
                    borderRadius: 14,
                    overflow: "hidden",
                    shadowColor: "#000",
                    shadowOffset: { width: 0, height: 1 },
                    shadowRadius: 4,
                    shadowOpacity: 0.05,
                    elevation: 2,
                },
                empty: {
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 10,
                    paddingHorizontal: 32,
                },
                emptyTitle: {
                    fontSize: fs(17),
                    fontWeight: "700",
                    color: colors.text,
                    textAlign: "center",
                },
                emptyBody: {
                    fontSize: fs(13),
                    lineHeight: lh(19),
                    color: colors.textSecondary,
                    textAlign: "center",
                },
            }),
        [colors]
    );
};
