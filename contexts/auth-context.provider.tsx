import { INITIAL_MANAGER_DATA } from "@/constants/Manager";
import { useStorageState } from "@/hooks";
import { IManagers } from "@/shared-libs/firestore/trendly-pro/models/managers";
import { Console } from "@/shared-libs/utils/console";
import type { AuthMethod } from "@/shared-constants/analytics-events";
import { track } from "@/shared-libs/utils/analytics";
import { getStoredAttribution, hasAttribution } from "@/utils/attribution";
import { expectedAuthErrorMessage } from "@/utils/auth-errors";
import { AuthApp } from "@/shared-libs/utils/firebase/auth";
import { isStudioShell, studioHandoff } from "@/utils/studio-shell/shell";
import { FirestoreDB } from "@/shared-libs/utils/firebase/firestore";
import { HttpWrapper } from "@/shared-libs/utils/http-wrapper";
import { PersistentStorage } from "@/shared-libs/utils/persistent-storage";
import Toaster from "@/shared-uis/components/toaster/Toaster";
import { Manager } from "@/types/Manager";
import { User } from "@/types/User";
import { updatedTokens } from "@/utils/push-notification/push-notification-token.native";
import { useColorScheme } from "@/components/theme/useColorScheme";
import { resetAndNavigate } from "@/utils/router";
import { useRouter } from "expo-router";
import {
    signInWithEmailAndPassword,
    signOut,
    UserCredential
} from "firebase/auth";
import {
    doc,
    getDoc,
    onSnapshot,
    setDoc,
    updateDoc
} from "firebase/firestore";
import {
    createContext,
    useContext,
    useEffect,
    useState,
    type PropsWithChildren,
} from "react";
import { Platform } from "react-native";

interface AuthContextProps {
    getManager: (managerId: string) => Promise<Manager | null>;
    getInfluencerById: (influencerId: string) => Promise<User | null>;
    isLoading: boolean;
    session?: string | null;
    setSession: (value: string | null) => void;
    signIn: (email: string, password: string) => void;
    signOutManager: () => Promise<void>;
    signUp: (name: string, email: string, password: string) => Promise<boolean>;
    updateManager: (
        managerId: string,
        manager: Partial<Manager>
    ) => Promise<void>;
    manager: Manager | null;
    firebaseSignIn: Function,
    firebaseSignUp: Function
}

const AuthContext = createContext<AuthContextProps>({
    getManager: () => Promise.resolve(null),
    getInfluencerById: () => Promise.resolve(null),
    isLoading: false,
    setSession: () => null,
    session: null,
    signIn: (email: string, password: string) => null,
    signOutManager: async () => { },
    signUp: (name: string, email: string, password: string) => Promise.resolve(false),
    updateManager: () => Promise.resolve(),
    manager: null,
    firebaseSignIn: () => { },
    firebaseSignUp: () => { }
});

export const useAuthContext = () => useContext(AuthContext);

/**
 * Which credential the user actually authenticated with. Firebase reports this
 * as a provider id ("google.com"), which is not what an analytics funnel wants
 * to be grouped by.
 */
const authMethodOf = (credential: UserCredential): AuthMethod => {
    const providerId = credential.user?.providerData?.[0]?.providerId;
    if (providerId === "google.com") return "google";
    if (providerId === "apple.com") return "apple";
    return "email";
};

export const isWorkEmail = (email: string): boolean => {
    // For now made it so that all the emails are allowed to register
    return true
    // const generalDomains = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com", "protonmail.com"];
    // const emailDomain = email.split("@")[1]?.toLowerCase();
    // return emailDomain ? !generalDomains.includes(emailDomain) : false;
};

export const AuthContextProvider: React.FC<PropsWithChildren> = ({
    children,
}) => {
    const [[isLoading, session], setSession] = useStorageState("manager");
    const [manager, setManager] = useState<Manager | null>(null);
    const router = useRouter();
    /** OS color scheme; AuthContext sits above ThemeProvider, so useTheme() is invalid here. */
    const colorScheme = useColorScheme();

    const fetchManager = () => {
        if (session) {
            const managerDocRef = doc(FirestoreDB, "managers", session);

            const unsubscribe = onSnapshot(managerDocRef, (managerSnap) => {
                if (managerSnap.exists()) {
                    const managerData = {
                        ...(managerSnap.data() as Manager),
                        id: managerSnap.id as string,
                    };
                    setManager(managerData);
                } else {
                    // A signed-in session with no managers/<uid> document. Real
                    // and worth reporting, but it needs the uid to be
                    // actionable — the bare string gave Sentry one
                    // undiagnosable group for every affected account.
                    Console.error(
                        new Error(`Manager document missing for signed-in session ${session}`),
                        "fetchManager"
                    );
                }
            });

            return unsubscribe;
        }
    };

    useEffect(() => {
        return fetchManager();
    }, [session]);

    /*
     * Adopt the session the Trendly Studio window handed over.
     *
     * `session` here is not Firebase auth state — it is a stored manager uid
     * that only this file's own sign-in paths write. The desktop hand-off
     * signs Firebase in and stops, so without this the window ends up holding
     * a valid Firebase user, a 200 from redeem and a `managers/<uid>` it can
     * read, and still renders Sign in / Sign up: every piece in place and the
     * one that says "signed in" never written.
     *
     * Gated on `isStudioShell()`, which is false off the web and false in an
     * ordinary browser, so no other surface can pick a session up from a
     * Firebase user it did not sign in itself.
     */
    useEffect(() => {
        if (!isStudioShell()) return;
        let dropped = false;
        void studioHandoff.then(() => {
            const uid = AuthApp.currentUser?.uid;
            if (!dropped && uid) setSession(uid);
        });
        return () => {
            dropped = true;
        };
        // Once, on mount: the hand-off happens at most once per page load.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        AuthApp.authStateReady().then(() => {
            if (!AuthApp.currentUser) {
                PersistentStorage.clear("streamToken")
            }
        })
    }, [])

    const firebaseSignIn = async (manager: UserCredential) => {
        const managerCredential = manager
        setSession(managerCredential.user.uid);

        HttpWrapper.fetch("/api/v2/chat/auth", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
        });

        // Identity itself is set by AnalyticsProvider once `manager` resolves,
        // so this event only needs to say HOW they got in.
        track("login_completed", { method: authMethodOf(managerCredential) });

        console.log("Came before going to Explore influencer");

        // For existing managers, redirect to the main screen.
        router.replace("/discover");
        Toaster.success("Signed In Successfully!");
    }

    const firebaseSignUp = (manager: UserCredential) => {
        setSession(manager.user.uid);

        // ⭐ The acquisition conversion. Fired here rather than in signIn
        // because this is the only path that creates a NEW account, so it
        // cannot double-count a returning user.
        getStoredAttribution()
            .then((attribution) => {
                track("signup_completed", {
                    method: authMethodOf(manager),
                    has_attribution: hasAttribution(attribution),
                });
            })
            .catch(() => {
                track("signup_completed", {
                    method: authMethodOf(manager),
                    has_attribution: false,
                });
            });

        HttpWrapper.fetch("/api/v2/chat/auth", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
        });

        resetAndNavigate({
            pathname: "/onboarding",
            params: {
                firstBrand: "true",
            },
        });
    }

    const signIn = async (email: string, password: string) => {
        try {

            if (!email || !password) {
                Toaster.error("Please enter your email and password.");
                return;
            }
            const managerCredential = await signInWithEmailAndPassword(
                AuthApp,
                email,
                password
            );

            const managerRef = await doc(FirestoreDB, "managers", managerCredential.user.uid);
            const findUser = await getDoc(managerRef);
            const isExistingUser = findUser.exists();

            if (!isExistingUser) {
                const userData: IManagers = {
                    ...INITIAL_MANAGER_DATA,
                    settings: {
                        ...INITIAL_MANAGER_DATA.settings,
                        theme: colorScheme,
                    },
                    name: managerCredential.user.displayName || "",
                    email: email,
                    profileImage: managerCredential.user.photoURL || "",
                };
                await setDoc(managerRef, userData);
            }

            Console.log("User logged in", isExistingUser, managerCredential.user)
            if (isExistingUser) {
                firebaseSignIn(managerCredential);
            } else {
                firebaseSignUp(managerCredential);
            }
        } catch (error) {
            // A wrong password is the form working, not a fault to report.
            const expected = expectedAuthErrorMessage(error);
            if (expected) {
                Toaster.error(expected);
                return;
            }
            Console.error(error, "Error signing in");
            Toaster.error("Error signing in. Please try again.");
        }
    };

    const signUp = async (name: string, email: string, password: string): Promise<boolean> => {
        if (!name || !email || !password) {
            Toaster.error("Please fill in all fields.");
            return false;
        }
        if (!isWorkEmail(email)) {
            Toaster.error("Please enter a work email to proceed.");
            return false;
        }

        // E1 of the email sub-funnel. Fired before the request, so a signup
        // that fails on the network or in Firebase still has a denominator —
        // without it, a broken signup endpoint looks like nobody trying.
        track("signup_email_submitted", {});

        try {
            const response = await HttpWrapper.fetch("/onboard/signup", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email,
                    password,
                    name,
                }),
            });

            const data = await response.json();
            Console.log("Signup API Response:", data);

            // E2. A 2xx from /onboard/signup means the account was created AND
            // the mail was dispatched — the handler does both and cannot report
            // them apart, so this one event covers both from the client's view.
            // The backend's own signup_verification_email_sent is the precise
            // counterpart: a gap between the two counts is mail delivery
            // failing, which is invisible from here.
            track("signup_email_registered", {});

            Toaster.success("Verification Email Sent!");
            return true;
        } catch (error: any) {
            const expected = expectedAuthErrorMessage(error);
            if (expected) {
                Toaster.error(expected);
                return false;
            }
            // Console.error's signature is (error, tag). These were the wrong
            // way round, so Sentry recorded the literal string "Signup error:"
            // as the exception and the real failure — the backend's /onboard/signup
            // response — as a tag, which is why that issue said nothing.
            Console.error(error, "Signup error");
            const message = await HttpWrapper.extractErrorMessage(error).catch(() => null);
            Toaster.error(message || "Signup failed. Please try again.");
            return false;
        }
    };

    const signOutManager = async () => {
        try {
            if (Platform.OS !== "web") {
                // Remove push notification token from the database
                const newUpdatedTokens = await updatedTokens(manager);

                if (newUpdatedTokens) {
                    await updateManager(session as string, {
                        pushNotificationToken: newUpdatedTokens,
                    });
                }
            }
            PersistentStorage.clear("streamToken");
        } catch (e) {
            Console.error(e, "Sign out Error");
        }

        PersistentStorage.setItemWithExpiry("suppress_lets_start", "true", 0.25); // 0.25 hours

        try {
            await signOut(AuthApp);
            track("logout", {});
            Toaster.success("Signed Out Successfully!");
        } catch (error) {
            Console.error(error, "Error signing out");
        } finally {
            setSession("");
            setManager(null);
        }
    };

    const getManager = async (managerId: string): Promise<Manager | null> => {
        const managerRef = doc(FirestoreDB, "managers", managerId);
        const managerSnap = await getDoc(managerRef);

        if (managerSnap.exists()) {
            const managerData = {
                ...(managerSnap.data() as Manager),
                id: managerSnap.id as string,
            };
            setManager(managerData);
            return managerData;
        }

        return null;
    };

    const getInfluencerById = async (
        influencerId: string
    ): Promise<User | null> => {
        const userRef = doc(FirestoreDB, "users", influencerId);
        const userSnap = await getDoc(userRef);

        if (userSnap.exists()) {
            const userData = {
                ...(userSnap.data() as User),
                id: userSnap.id as string,
            };
            return userData;
        }

        return null;
    };

    const updateManager = async (
        managerId: string,
        manager: Partial<Manager>
    ): Promise<void> => {
        const managerRef = doc(FirestoreDB, "managers", managerId);

        await updateDoc(managerRef, {
            ...manager,
        });
    };

    return (
        <AuthContext.Provider
            value={{
                getManager,
                getInfluencerById,
                isLoading,
                session,
                setSession,
                signIn,
                signOutManager,
                signUp,
                updateManager,
                manager,
                firebaseSignIn,
                firebaseSignUp
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};
