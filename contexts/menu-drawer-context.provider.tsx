import { usePathname } from "expo-router";
import React, {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";

interface MenuDrawerState {
    open: boolean;
    openDrawer: () => void;
    closeDrawer: () => void;
}

const MenuDrawerContext = createContext<MenuDrawerState>({
    open: false,
    openDrawer: () => { },
    closeDrawer: () => { },
});

export const useMenuDrawer = () => useContext(MenuDrawerContext);

/**
 * Open/closed state for the brand menu drawer.
 *
 * It lives above the router rather than inside a screen because the drawer is
 * mounted once, over the whole tab shell, and is opened from five different
 * headers. A closing rule sits here too: the drawer overlays the navigator
 * instead of living in it, so a route change would otherwise leave it hanging
 * open over the screen the user just asked for.
 */
export const MenuDrawerProvider: React.FC<{ children: React.ReactNode }> = ({
    children,
}) => {
    const [open, setOpen] = useState(false);
    const openDrawer = useCallback(() => setOpen(true), []);
    const closeDrawer = useCallback(() => setOpen(false), []);

    const pathname = usePathname();
    const lastPath = useRef(pathname);
    useEffect(() => {
        if (lastPath.current === pathname) return;
        lastPath.current = pathname;
        setOpen(false);
    }, [pathname]);

    const value = useMemo(
        () => ({ open, openDrawer, closeDrawer }),
        [open, openDrawer, closeDrawer]
    );

    return (
        <MenuDrawerContext.Provider value={value}>
            {children}
        </MenuDrawerContext.Provider>
    );
};
