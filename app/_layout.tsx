import FontAwesome from "@expo/vector-icons/FontAwesome";
import {
    DarkTheme,
    DefaultTheme,
    ThemeProvider,
} from "@react-navigation/native";
import { useFonts } from "expo-font";
import {
    Href,
    Stack,
    useLocalSearchParams,
    usePathname,
    useRouter,
    useSegments
} from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";

import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";

import DownloadApp from "@/components/download";
import { useColorScheme } from "@/components/theme/useColorScheme";
import { DEFAULT_MEMBER_LANDING_PAGE } from "@/constants/App";
import CustomPaperTheme from "@/constants/Themes/Theme";
import {
    AuthContextProvider,
    AWSContextProvider,
    LocationContextProvider,
    NicheProvider,
    ThemeOverrideProvider,
    TransitionProvider,
    useAuthContext,
    useThemeOverride
} from "@/contexts";
import UpdateProvider from "@/shared-libs/contexts/update-provider";
import { AnalyticsProvider } from "@/contexts/analytics-context.provider";
import MarketingPixels from "@/shared-libs/marketing/MarketingPixels";
import { ConfirmationModalProvider } from "@/shared-uis/components/ConfirmationModal";
import { GlobalErrorFallback } from "@/shared-uis/components/GlobalErrorFallback";
import { toastConfig } from "@/shared-uis/components/toaster/Toaster";
import {
    consumePendingDeepLink,
    isPublicDeepLink,
    usePendingDeepLink,
} from "@/utils/deep-link-intent";
import { resetAndNavigate } from "@/utils/router";
import { onStudioNavigate, studioHandoff, studioHandoffPending } from "@/utils/studio-shell/shell";
import { BottomSheetModalProvider } from "@gorhom/bottom-sheet";
import { Provider } from "react-native-paper";
import Toast from "react-native-toast-message";

export function ErrorBoundary({
    error,
    retry,
}: {
    error: Error;
    retry: () => Promise<void>;
}) {
    return <GlobalErrorFallback error={error} retry={retry} />;
}

export const unstable_settings = {
    initialRouteName: "index",
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
    const [loaded, error] = useFonts({
        SpaceMono: require("../assets/fonts/SpaceMono-Regular.ttf"),
        ...FontAwesome.font,
    });

    /*
     * A font that did not arrive is cosmetic. It must not take the app down.
     *
     * This was the Expo Router template's `if (error) throw error`, which
     * nobody revisited. On the web, expo-font loads through
     * `fontfaceobserver`, and that rejects with "6000ms timeout exceeded" if
     * a font file has not arrived in six seconds. On a slow connection that
     * is an ordinary Tuesday — and it took down the WHOLE app two different
     * ways: the throw landed in the error boundary as "TRENDLY - SYSTEM
     * ERROR, Error Code: 500", and before it did, `!loaded` returned null,
     * so the page sat blank. Neither says anything about fonts, so it reads
     * as the app being broken.
     *
     * Now a failure is logged and the app renders in the fallback font,
     * which is what the browser was already showing anyway.
     */
    useEffect(() => {
        if (error) {
            console.warn(
                "[fonts] a font did not load; rendering in the fallback font instead",
                error,
            );
        }
    }, [error]);

    /*
     * Settled, not loaded: failing counts.
     *
     * The timer is a backstop for the case the observer never settles at
     * all — no error, no load, just silence, which leaves the person at a
     * blank page with nothing to click. Eight seconds is past
     * fontfaceobserver's own six, so in the normal slow-font case the error
     * path above has already run and this never fires.
     */
    const [fontsTimedOut, setFontsTimedOut] = useState(false);
    useEffect(() => {
        if (loaded || error) return;
        const t = setTimeout(() => setFontsTimedOut(true), 8000);
        return () => clearTimeout(t);
    }, [loaded, error]);

    const fontsSettled = loaded || error != null || fontsTimedOut;

    useEffect(() => {
        if (fontsSettled) {
            SplashScreen.hideAsync();
        }
    }, [fontsSettled]);

    if (!fontsSettled) {
        return null;
    }

    return (
        <GestureHandlerRootView>
            <MarketingPixels />
            <UpdateProvider force={true}>
                <AuthContextProvider>
                    <AnalyticsProvider>
                        <LocationContextProvider>
                            <ThemeOverrideProvider>
                                <RootLayoutStack />
                            </ThemeOverrideProvider>
                        </LocationContextProvider>
                    </AnalyticsProvider>
                </AuthContextProvider>
            </UpdateProvider>
        </GestureHandlerRootView>
    );
}

const RootLayoutStack = () => {
    const colorScheme = useColorScheme();
    const router = useRouter();
    const pathname = usePathname();
    const params = useLocalSearchParams();
    const segments = useSegments();
    const { isLoading, session, manager } = useAuthContext();
    const { themeOverride, setThemeOverride } = useThemeOverride();
    const pendingDeepLink = usePendingDeepLink();
    /*
     * Whether the desktop hand-off has finished, so the gate below can decide.
     *
     * The gate holds while a hand-off is in flight, and a REFUSED ticket would
     * otherwise hold it forever: `session` never changes, so the effect never
     * re-runs, and the window sits on the requested screen with no session and
     * no sign-in prompt — silence, which is the worst of the three outcomes.
     * Starts settled in the native bundle, where the promise is already
     * resolved and this costs one comparison.
     */
    /*
     * The Studio window moving between its own rows.
     *
     * `router.replace`, not a reload: the app is already booted and the
     * screen is one route away, so loading the whole document again — bundle,
     * Firebase, hand-off and all — is seconds of spinner for nothing. Replace
     * rather than push, because the window's sidebar is the history; a stack
     * growing behind it would have Back mean something the person never did.
     *
     * Off the web this is a no-op subscription, so nothing changes on a phone.
     */
    useEffect(() => {
        return onStudioNavigate((path) => {
            router.replace(path as Href);
        });
    }, [router]);

    const [handoffSettled, setHandoffSettled] = useState(!studioHandoffPending());
    useEffect(() => {
        if (handoffSettled) return;
        void studioHandoff.finally(() => setHandoffSettled(true));
    }, [handoffSettled]);

    const appTheme = themeOverride ?? manager?.settings?.theme ?? colorScheme;
    const navigationTheme = appTheme === "dark" ? DarkTheme : DefaultTheme;

    useEffect(() => {
        if (themeOverride && manager?.settings?.theme === themeOverride) {
            setThemeOverride(null);
        }
    }, [themeOverride, manager?.settings?.theme, setThemeOverride]);

    useEffect(() => {
        const inAuthGroup = segments[0] === "(auth)";
        const inMainGroup = segments[0] === "(main)";
        const inOnboardingGroup = segments[1] === "(onboarding)";

        if (isLoading) return;

        // A session hand-off from the Trendly Studio desktop window is still in
        // flight. There is no session yet and there is about to be one, so
        // deciding now would send the window to the sign-in screen a moment
        // before the sign-in completes — and the bounce back would land on the
        // default page rather than the screen the desktop asked for. Always
        // false in the native bundle, which has no such flow.
        if (studioHandoffPending()) return;

        if (!session) {
            // A public destination (a shared strategy / calendar / content link)
            // renders without a session, so honour it now. Parking it would send
            // the recipient to sign-up instead — and the recipient of a share link
            // is usually not a Trendly user at all.
            if (pendingDeepLink && isPublicDeepLink(pendingDeepLink)) {
                consumePendingDeepLink();
                resetAndNavigate(pendingDeepLink as Href);
                return;
            }
            // On boot up, session doesn't exist and user is in main group or /, redirect to pre-signin
            // resetAndNavigate("/pre-signin");
            if (inMainGroup || pathname === "/") {
                resetAndNavigate("/lets-start");
            }
            // Any other parked deep link is deliberately NOT consumed here: that
            // is the deferred-deep-link case (tap ad → install → first open), so
            // it has to survive the trip through sign-in and be replayed below.
            return;
        }

        // Onboarding owns its own navigation — brand creation, then the paywall.
        // A deep link must not cut in front of that; it stays parked until the
        // user reaches the app proper, and is honoured on the next run.
        if (inOnboardingGroup) return;

        // A destination Branch resolved outranks the default landing page, and
        // is replayed from here rather than from the Branch callback so it can
        // never race this gate or fire before the router has mounted.
        if (pendingDeepLink) {
            consumePendingDeepLink();
            resetAndNavigate(pendingDeepLink as Href);
            return;
        }

        if (inAuthGroup || pathname === "/") {
            // On boot up, session exist and user is in auth group or /, redirect to collaborations
            resetAndNavigate(DEFAULT_MEMBER_LANDING_PAGE);
        }
        // Redirect to respective screen
    }, [session, isLoading, pathname, pendingDeepLink, handoffSettled]);

    return (
        <ThemeProvider value={navigationTheme}>
            <AWSContextProvider>
                <Provider theme={CustomPaperTheme(navigationTheme)}>
                    <TransitionProvider>
                        <DownloadApp />
                        <ConfirmationModalProvider>
                            <BottomSheetModalProvider>
                                <NicheProvider>
                                    <Stack
                                        screenOptions={{
                                            headerShown: false,
                                        }}
                                    >
                                        <Stack.Screen name="index" />
                                        <Stack.Screen name="+not-found" />
                                    </Stack>
                                    <Toast config={toastConfig} />
                                </NicheProvider>
                            </BottomSheetModalProvider>
                        </ConfirmationModalProvider>
                    </TransitionProvider>
                </Provider>
            </AWSContextProvider>
        </ThemeProvider>
    );
};
