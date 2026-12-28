import { useCloudMessagingContext } from "@/shared-libs/contexts/cloud-messaging.provider";
import { Console } from "@/shared-libs/utils/console";
import { AuthApp } from "@/shared-libs/utils/firebase/auth";
import { HttpWrapper } from "@/shared-libs/utils/http-wrapper";
import { PersistentStorage } from "@/shared-libs/utils/persistent-storage";
import Toaster from "@/shared-uis/components/toaster/Toaster";
import { router } from "expo-router";
import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useState,
    type PropsWithChildren,
} from "react";
import { Platform } from "react-native";
import { StreamChat } from "stream-chat";
import { useAuthContext } from "./auth-context.provider";
import {
    decideConnect,
    isNoChatRefusal,
    MAX_TRANSIENT_ATTEMPTS,
} from "./chat-connect-policy";
import StreamWrapper from "./stream-wrapper";
import { streamClient } from "./streamClient";

export { streamClient };

interface ChatContextProps {
    loading: boolean,
    isStreamConnected: boolean,
    /** `force` clears a cached refusal — pass it after an action that creates a channel. */
    connectUser: (force?: boolean) => Promise<string>;
    fetchMembers: (channel: string) => Promise<any>;
    addMemberToChannel: (channel: string, member: string) => void;
    fetchChannelCid: (channelId: string) => Promise<string>;
    removeMemberFromChannel: (
        channel: string,
        member: string
    ) => Promise<boolean>;
    hasError?: boolean;
    /** The account has no chat at all; nothing to connect to and nothing to retry. */
    chatUnavailable: boolean;
    deregisterTokens?: Function;
    unreadCount: number;
}

const ChatContext = createContext<ChatContextProps>({
    loading: false,
    // createGroupWithMembers: async () => Promise.resolve({} as Channel),
    isStreamConnected: false,
    connectUser: async () => "",
    fetchMembers: async () => { },
    addMemberToChannel: async () => { },
    // sendSystemMessage: async () => { },
    fetchChannelCid: async () => "",
    removeMemberFromChannel: async () => false,
    hasError: false,
    chatUnavailable: false,
    deregisterTokens: () => { Console.log("No deregister function provided") },
    unreadCount: 0,
});

export const useChatContext = () => useContext(ChatContext);

export const ChatContextProvider: React.FC<PropsWithChildren> = ({
    children,
}) => {
    const [token, setToken] = useState("");
    const [hasError, setHasError] = useState(false)
    const [chatUnavailable, setChatUnavailable] = useState(false)
    const [isStreamConnected, setIsStreamConnected] = useState(false)
    const [unreadCount, setUnreadCount] = useState(0)
    const [loading, setLoading] = useState(false)

    const [client, setClient] = useState<StreamChat | null>(null);

    const { getToken, registerPushTokenWithStream, updatedTokens } = useCloudMessagingContext()

    const { manager: user, session } = useAuthContext();

    const connectStream = async (streamToken: string) => {
        await streamClient.connectUser({
            id: user?.id as string,
            name: user?.name as string,
            image: (user?.profileImage as string) || "",
        }, streamToken).then(async () => {
            setClient(streamClient);
            tokenRef.current = streamToken;
            setToken(streamToken);
            PersistentStorage.set("streamToken", streamToken)
            listenToNewMessages();
            setHasError(false);
            setIsStreamConnected(true)
            getToken().then(token => registerPushTokenWithStream(token))
        });
    };

    const listenToNewMessages = async () => {
        if (!streamClient) return;

        const uCount = await streamClient.getUnreadCount()
        setUnreadCount(uCount.total_unread_count);

        const updateReadCount = async () => {
            const unreadCounts = await streamClient.getUnreadCount();
            setUnreadCount(unreadCounts.total_unread_count);
        }

        streamClient.on("notification.message_new", async (event) => {
            if (Platform.OS === "web") {
                const channel = event.channel;
                const message = event.message;

                console.log("Event received:", event);
                Toaster.notification((channel as any)?.name || "New message received", message?.text || "You have a new message", () => {
                    if (channel) {
                        router.push(`/channel/${channel.cid}`);
                    }
                });
            }
            updateReadCount()
        });

        streamClient.on("notification.mark_read", async () => {
            updateReadCount();
        });
        streamClient.on("notification.mark_all_read", async () => {
            updateReadCount();
        });
        streamClient.on("message.new", async (event) => {
            updateReadCount();
        });
        streamClient.on("connection.recovered", async () => {
            updateReadCount();
        });
    }

    /**
     * The request currently in flight, so that N simultaneous callers make ONE
     * call instead of N. `token` cannot do this job: it is state, so every
     * caller in the same tick still reads "".
     */
    const inFlight = useRef<Promise<string> | null>(null);
    /** Transient failures so far, for the account in `attemptsUid`. */
    const attempts = useRef(0);
    /** Which account `attempts` is counting for; a different one starts fresh. */
    const attemptsUid = useRef<string | null>(null);
    /** The uid whose account the backend has refused. Null when none has been. */
    const refusedUid = useRef<string | null>(null);
    /**
     * `token` again, as a ref.
     *
     * Not redundant: callers capture `connectUser` in frozen closures — see
     * channel-list.tsx's useFocusEffect(useCallback(..., [])) — so the `token`
     * such a closure reads is whatever it was on the render that created it,
     * i.e. "". Deciding on that would send a request while already connected.
     * A ref is read at call time, so it cannot go stale.
     */
    const tokenRef = useRef("");

    const connectUser = async (force = false): Promise<string> => {
        const uid = user?.id as string | undefined;
        if (!uid) return "";

        if (attemptsUid.current !== uid) {
            attemptsUid.current = uid;
            attempts.current = 0;
        }

        if (force) {
            // An explicit action — accepting an application, opening a channel
            // — is what creates the channel that flips `isChatConnected`
            // server-side, so a refusal cached at boot is now stale and the
            // budget starts over.
            refusedUid.current = null;
            attempts.current = 0;
            setChatUnavailable(false);
        }

        const decision = decideConnect({
            uid,
            token: tokenRef.current,
            refusedUid: refusedUid.current,
            attempts: attempts.current,
            attemptsUid: attemptsUid.current,
            hasInFlight: inFlight.current !== null,
            force,
        });

        switch (decision.action) {
            case "use_token":
                Console.log("Already connected to Chat")
                return tokenRef.current
            case "join_in_flight":
                Console.log("Chat connect already in flight — joining it")
                return (inFlight.current as Promise<string>)
            case "skip":
                if (decision.because === "refused") {
                    Console.log("Chat unavailable for this account — not asking again")
                } else if (decision.because === "exhausted") {
                    Console.log("Gave up connecting to chat after", MAX_TRANSIENT_ATTEMPTS, "attempts")
                }
                return ""
        }

        Console.log("Connecting to Chat")
        setLoading(true);
        const run = (async (): Promise<string> => {
            try {
                const storedToken = await PersistentStorage.get("streamToken")
                if (storedToken) {
                    Console.log("Connecting from Stored Token")
                    await connectStream(storedToken);
                    return storedToken
                }
                const response = await HttpWrapper.fetch("/api/v2/chat/connect", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                });

                const data = await response.json();

                if (!!data.token) {
                    attempts.current = 0;
                    await connectStream(data.token);
                    return (data.token as string)
                } else {
                    throw { message: "No token provided" }
                }
            } catch (error) {
                Console.log("Error connecting to chat", error);
                tokenRef.current = "";
                setToken("")
                PersistentStorage.clear("streamToken")

                if (isNoChatRefusal(error)) {
                    // Permanent for this account. Deliberately does NOT set
                    // hasError: that flag drives the messages screen's
                    // focus-effect retry, and retrying a permanent refusal is
                    // what the storm was.
                    refusedUid.current = uid;
                    setChatUnavailable(true);
                } else {
                    attempts.current += 1;
                    setHasError(true)
                }
                return ""
            } finally {
                setLoading(false);
            }
        })();

        inFlight.current = run;
        try {
            return await run;
        } finally {
            inFlight.current = null;
        }
    };

    // Keyed on the uid, NOT on `user`. `manager` is rebuilt as a fresh object
    // by the auth context's onSnapshot, so `[user]` re-fired this effect on
    // every snapshot of managers/<uid> — one of the ways the same refused call
    // got made over and over.
    useEffect(() => {
        if (user?.id) {
            connectUser();
        }
    }, [user?.id]);

    useEffect(() => {
        AuthApp.authStateReady().then(async () => {
            HttpWrapper.fetch("/api/v2/chat/auth", { method: "POST", });
        })
    }, [])


    const fetchMembers = async (channel: string) => {
        const channelToWatch = streamClient.channel("messaging", channel);
        await channelToWatch.watch();
        const membersList = Object.values(channelToWatch.state.members);

        return membersList;
    };

    const addMemberToChannel = async (channel: string, member: string) => {
        try {
            const channelToWatch = streamClient.channel("messaging", channel);
            await channelToWatch
                .addMembers([member])
                .then(() => { })
                .catch((error) => {
                    Console.error(error);
                });
        } catch (error) {
            Console.error(error);
        }
    };

    const removeMemberFromChannel = async (channel: string, member: string) => {
        try {
            const channelToWatch = streamClient.channel("messaging", channel);
            await channelToWatch
                .removeMembers([member])
                .then(() => {
                    return true;
                })
                .catch((error) => {
                    Console.error(error);
                    return false;
                });

            return false;
        } catch (error) {
            Console.error(error);
            return false;
        }
    };

    const fetchChannelCid = async (channelId: string) => {
        const channel = streamClient.channel("messaging", channelId);
        await channel.watch();
        return channel.cid;
    };

    return (
        <ChatContext.Provider
            value={{
                loading,
                isStreamConnected,
                connectUser,
                fetchMembers,
                addMemberToChannel,
                fetchChannelCid,
                removeMemberFromChannel,
                hasError,
                chatUnavailable,
                deregisterTokens: updatedTokens,
                unreadCount,
            }}
        >
            <StreamWrapper>
                {children}
            </StreamWrapper>
        </ChatContext.Provider>
    );
};
