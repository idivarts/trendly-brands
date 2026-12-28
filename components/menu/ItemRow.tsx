import { fs } from "@/constants/Typography";
import Colors from "@/shared-uis/constants/Colors";
import { faChevronRight, faLock } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme, type Theme } from "@react-navigation/native";
import React, { useMemo } from "react";
import { Pressable, StyleSheet } from "react-native";
import { Text, View } from "../theme/Themed";
import type { Item } from "./use-menu-hubs";

/**
 * One navigable row in a brand-menu hub.
 *
 * Always pressable, even when locked: the handler reports the tap and then
 * declines to navigate. Withholding onPress made the highest-intent taps in
 * the menu invisible.
 */
const ItemRow: React.FC<{ item: Item; onPress: () => void }> = ({ item, onPress }) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const styles = useStyles(theme);
    const disabled = !!item.locked;

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                styles.itemRow,
                pressed && !disabled && styles.itemRowPressed,
            ]}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            accessibilityState={{ disabled }}
        >
            <View style={[styles.itemIcon, disabled && styles.itemIconDisabled]}>
                <FontAwesomeIcon
                    icon={item.icon}
                    size={16}
                    color={
                        disabled
                            ? colors.textSecondary
                            : theme.dark
                                ? colors.text
                                : colors.primary
                    }
                />
            </View>
            <View style={styles.itemText}>
                <Text style={[styles.itemTitle, disabled && styles.itemTitleDisabled]}>
                    {item.title}
                </Text>
                {disabled && <Text style={styles.itemLockReason}>{item.locked}</Text>}
            </View>
            {item.pro ? (
                <View style={styles.proPill}>
                    <FontAwesomeIcon icon={faLock} size={9} color={colors.text} />
                    <Text style={styles.proPillText}>Pro</Text>
                </View>
            ) : disabled ? (
                <FontAwesomeIcon icon={faLock} size={12} color={colors.textSecondary} />
            ) : (
                <FontAwesomeIcon icon={faChevronRight} size={14} color={colors.textSecondary} />
            )}
        </Pressable>
    );
};

export default ItemRow;

// ─── Styles ──────────────────────────────────────────────────────────────────

const useStyles = (theme: Theme) => {
    const colors = Colors(theme);
    return useMemo(
        () =>
            StyleSheet.create({
                itemRow: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    paddingHorizontal: 14,
                    paddingVertical: 14,
                    // Let the grouped card surface show through instead of the
                    // Themed <View> default black background.
                    backgroundColor: "transparent",
                },
                itemRowPressed: {
                    backgroundColor: colors.tag,
                },
                itemIcon: {
                    width: 34,
                    height: 34,
                    borderRadius: 10,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.tag,
                },
                itemIconDisabled: {
                    opacity: 0.6,
                },
                itemText: {
                    flex: 1,
                    gap: 2,
                    backgroundColor: "transparent",
                },
                itemTitle: {
                    fontSize: fs(15),
                    fontWeight: "500",
                    color: colors.text,
                },
                itemTitleDisabled: {
                    color: colors.textSecondary,
                },
                itemLockReason: {
                    fontSize: fs(11),
                    color: colors.textSecondary,
                    fontStyle: "italic",
                },
                proPill: {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    backgroundColor: colors.tag,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 8,
                },
                proPillText: {
                    fontSize: fs(10),
                    fontWeight: "700",
                    color: colors.text,
                    letterSpacing: 0.3,
                },
            }),
        [colors]
    );
};
