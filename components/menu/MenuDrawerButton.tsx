import { useMenuDrawer } from "@/contexts/menu-drawer-context.provider";
import { useBreakpoints } from "@/hooks";
import Colors from "@/shared-uis/constants/Colors";
import { isStudioShell } from "@/utils/studio-shell/shell";
import { faBars } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import React, { useMemo } from "react";
import { Pressable, StyleSheet } from "react-native";

/**
 * Opens the brand menu drawer. Belongs last in a PageHeader's right-hand
 * group, so it lands at the far right of every tab's header.
 *
 * Self-guarding, so the five screens can append it unconditionally:
 * - on xl the fixed sidebar is already this menu, and
 * - in the Trendly Studio window the host draws the navigation, at any width,
 *   so the drawer is never mounted there and this must not offer to open it.
 *
 * The tinted chip is not decoration: the Strategy header also carries a
 * hamburger for its own document list, and a bare glyph beside a bare glyph
 * gives the user nothing to tell them apart.
 */
const MenuDrawerButton: React.FC = () => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    const { openDrawer } = useMenuDrawer();
    const styles = useStyles(colors);

    if (xl || isStudioShell()) return null;

    return (
        <Pressable
            onPress={openDrawer}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Open brand menu"
        >
            <FontAwesomeIcon icon={faBars} size={17} color={colors.text} />
        </Pressable>
    );
};

export default MenuDrawerButton;

const useStyles = (colors: ReturnType<typeof Colors>) =>
    useMemo(
        () =>
            StyleSheet.create({
                button: {
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.tag,
                },
                pressed: {
                    opacity: 0.6,
                },
            }),
        [colors]
    );
