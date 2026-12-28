/**
 * MediaStage — the default "home" view of a content's media on the detail page.
 *
 * It shows the media that's already there and nothing else: there is no empty
 * placeholder box, because a large grey rectangle that says "No video yet" eats
 * the best space on the page to communicate nothing. With no media, the three
 * creation lanes ARE the stage.
 *
 * Exactly one lane owns the media at a time (see ./media-lane):
 *
 *   design   — an HTML design from the Design Studio. Previewed here even before
 *              it is rendered, by mounting the design's own frame read-only, so
 *              the user sees what the AI just made without exporting first.
 *   generate — photoreal image(s) from AI image generation, iterated from the
 *              prompt box below the preview (per-slide for a carousel).
 *   upload    — asset(s) the user picked. Slides can be added, removed, reordered.
 *
 * Picking a lane hides the others; clearing the media returns to the chooser.
 * Previews are laid out by ASPECT RATIO (measured where possible, else the
 * content type's canonical ratio) and never at a fixed height — a fixed height
 * renders a 9:16 reel inside a landscape box.
 */
import { ContentType } from "@/components/content-calendar/types";
import { fs, lh } from "@/constants/Typography";
import SectionLabel from "@/components/contents/detail/SectionLabel";
import { useBreakpoints } from "@/hooks";
import { useBrandContext } from "@/contexts/brand-context.provider";
import { useAWSContext } from "@/shared-libs/contexts/aws-context.provider";
import { Attachment } from "@/shared-libs/firestore/trendly-pro/constants/attachment";
import { IContentDesignV3Ref } from "@/shared-libs/firestore/trendly-pro/models/design-v3";
import DesignFilmFrame from "@/components/designs/DesignFilmFrame";
import { designMediaToShow } from "@/components/contents/detail/design-v3";
import { pickMedia, pickMediaMulti, PickedAsset } from "@/shared-libs/utils/media-picker";
import AssetPreviewModal from "@/shared-uis/components/carousel/asset-preview-modal";
import Colors from "@/shared-uis/constants/Colors";
import {
    faArrowUpFromBracket,
    faChevronLeft,
    faChevronRight,
    faImage,
    faPhotoFilm,
    faPlay,
    faPlus,
    faTrashCan,
    faWandMagicSparkles,
    faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-native-fontawesome";
import { useTheme } from "@react-navigation/native";
import VideoSurface from "@/components/shared/VideoSurface";
import { ResizeMode } from "expo-av";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Image,
    LayoutChangeEvent,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { AssetKind, IAsset } from "@/shared-libs/firestore/trendly-pro/models/asset";
import { recordAsset } from "@/hooks/use-asset-library";
import AssetsPanel from "./AssetsPanel";
import MediaAssetPreview from "./MediaAssetPreview";
import MediaLaneCards from "./MediaLaneCards";
import PlatformMediaTiles from "./PlatformMediaTiles";
import {
    platformMediaTiles,
    platformMediaWorthShowing,
    type MediaVariation,
} from "./platform-media";
// Aliased: `Platform` is react-native's own import in this file, and the
// collision makes `Platform[]` silently mean the RN module.
import type { Platform as ContentPlatform } from "@/shared-libs/firestore/trendly-pro/constants/platform";
import { clearLabelFor, laneIsReversible, lanesFor, MediaLane, MediaSource, resolveMediaLane } from "./media-lane";
import {
    acceptedAssetKinds,
    aspectError,
    MEDIA_SPEC,
    parseAspectRatio,
    pickerMediaType,
    previewAspect,
    remainingAssetSlots,
} from "./media-spec";
import { track } from "@/shared-libs/utils/analytics";

/** Tallest a preview may get, so a 9:16 design doesn't push the page apart. */
const MAX_PREVIEW_H = 420;

interface MediaStageProps {
    contentType: ContentType;
    /** Needed to persist a render straight from the stage. */
    contentId?: string | null;
    attachments: Attachment[];
    onAttachmentsChange: (next: Attachment[]) => void;
    /** Authoritative lane record from the content doc. */
    source?: MediaSource;
    /**
     * Pointer to this post's Design Studio v3 film, when it has one.
     *
     * The film is not edited here at all — "Design with AI" hands the whole
     * job to the studio, which is a screen of its own with the brief, the
     * timeline and the chat in it. What this pointer buys is the other half:
     * the post SHOWS the film it has, so a user who writes one and comes back
     * sees their media rather than an empty section.
     */
    designV3Ref?: IContentDesignV3Ref;
    /** Open Design Studio on this post's film, creating one if it has none. */
    onOpenDesign: () => void;
    /**
     * True while that is happening. Opening the studio is a lookup and
     * sometimes a creation — two requests — and without this the card looked
     * untouched for the whole of it.
     */
    openingDesign?: boolean;
    /** Clear the media (and unlink the film) back to the empty state. */
    onClearMedia: () => void;
    /** When true the media is read-only (content is scheduled or posted). */
    readOnly?: boolean;
    /**
     * The destinations this post targets, and their variations.
     *
     * ⚠️ Needed because the media above is no longer the media. A design can
     * hold one cut per platform, and each cut's films land on THAT platform's
     * variation `attachments` — so the stage draws one film while two others
     * exist, and nothing on the page says so. These two props are what let the
     * row underneath answer "what does each platform actually get".
     *
     * Both absent is the normal case for a post whose destinations all publish
     * the same thing, and nothing is drawn.
     */
    platforms?: ContentPlatform[];
    variations?: MediaVariation[];
    /** The post's caption and hashtags, for reading what each platform inherits. */
    caption?: string;
    hashtags?: string;
}

const videoUrlOf = (a: Attachment): string | null =>
    Platform.OS === "ios"
        ? a.appleUrl ?? a.playUrl ?? null
        : a.playUrl ?? a.appleUrl ?? null;

const isVideoAttachment = (a: Attachment) => a.type === "video" || a.type === "reel";

const MediaStage: React.FC<MediaStageProps> = ({
    contentType,
    contentId = null,
    attachments,
    onAttachmentsChange,
    source,
    designV3Ref,
    onOpenDesign,
    openingDesign,
    onClearMedia,
    readOnly = false,
    platforms,
    variations,
    caption = "",
    hashtags = "",
}) => {
    const theme = useTheme();
    const colors = Colors(theme);
    const { xl } = useBreakpoints();
    const styles = useStyles(colors);
    const spec = MEDIA_SPEC[contentType];
    const { uploadFileUri } = useAWSContext();
    const { selectedBrand } = useBrandContext();
    const brandId = selectedBrand?.id;

    const [uploading, setUploading] = useState(false);
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [previewOpen, setPreviewOpen] = useState(false);
    const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
    const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
    // Measured width of the stage, needed to scale the design frame.
    const [stageWidth, setStageWidth] = useState(0);
    // Slide-strip scrolling. The strip is horizontally scrollable, which a
    // trackpad handles and a plain mouse wheel does not — without arrows, every
    // slide past the visible ones is simply unreachable with a mouse.
    const stripRef = useRef<ScrollView | null>(null);
    const [stripX, setStripX] = useState(0);
    const [stripViewW, setStripViewW] = useState(0);
    const [stripContentW, setStripContentW] = useState(0);

    const hasMedia = attachments.length > 0;


    // The lane the data says owns this media, and the one the user just picked
    // (before any media exists to prove it). Resolved always wins.
    const resolvedLane = useMemo(
        () => resolveMediaLane({ designV3Ref, attachments, source }),
        [designV3Ref, attachments, source]
    );
    const [pickedLane, setPickedLane] = useState<MediaLane | null>(null);
    const lane = resolvedLane ?? pickedLane;

    // What each destination is actually going to post. Pure, tested, and the
    // same merge the publisher runs: components/contents/detail/platform-media.ts.
    const platformMediaInput = useMemo(
        () => ({
            platforms: platforms ?? [],
            attachments,
            caption,
            hashtags,
            variations,
            multi: spec.multi,
        }),
        [platforms, attachments, caption, hashtags, variations, spec.multi]
    );
    const showPlatformTiles = useMemo(
        () => platformMediaWorthShowing(platformMediaInput),
        [platformMediaInput]
    );
    const tiles = useMemo(
        () => (showPlatformTiles ? platformMediaTiles(platformMediaInput) : []),
        [showPlatformTiles, platformMediaInput]
    );

    // Once the data commits a lane, drop the local pick so the two can't disagree
    // (e.g. the user picks "generate", the generation lands, `source` takes over).
    useEffect(() => {
        if (resolvedLane) setPickedLane(null);
    }, [resolvedLane]);

    const onStageLayout = useCallback((e: LayoutChangeEvent) => {
        setStageWidth(e.nativeEvent.layout.width);
    }, []);

    const openPreview = useCallback((a: Attachment) => {
        if (isVideoAttachment(a)) {
            setPreviewVideoUrl(videoUrlOf(a));
            setPreviewImageUrl(null);
        } else {
            setPreviewImageUrl(a.imageUrl ?? null);
            setPreviewVideoUrl(null);
        }
        setPreviewOpen(true);
    }, []);

    const uploadPicked = useCallback(
        (p: PickedAsset) =>
            uploadFileUri({
                id: p.assetId ?? p.uri,
                localUri: p.uri,
                uri: p.uri,
                type: p.type,
            }),
        [uploadFileUri]
    );

    /**
     * Upload a picked file AND file it in the brand's library.
     *
     * The second half is not bookkeeping. A library row is what makes the file
     * reachable from another post, and for a VIDEO it is also what starts
     * ingest — the backend queues the probe and the frame sampling when a new
     * video row is created, and the transcript and shot list follow from that.
     * An upload that is never recorded is usable here and nowhere else.
     *
     * The record is awaited rather than fired off, so a user who uploads and
     * immediately opens the library sees what they just added; it fails
     * silently by design (see `recordAsset`), because the file is already up.
     */
    const uploadAndFile = useCallback(
        async (p: PickedAsset): Promise<Attachment> => {
            const uploaded = await uploadPicked(p);
            // `playUrl` for a video, NOT `videoUrlOf` — that prefers the Apple
            // HLS url on iOS, which is a playlist. The library's url is what
            // ffprobe and ffmpeg are pointed at when the video is ingested, and
            // what a composition clip decodes, so it has to be the plain file.
            const url = isVideoAttachment(uploaded)
                ? uploaded.playUrl ?? uploaded.appleUrl ?? ""
                : uploaded.imageUrl ?? "";
            await recordAsset(brandId, {
                kind: (p.type === "video" ? "video" : "image") as AssetKind,
                url,
                width: p.width,
                height: p.height,
                originContentId: contentId ?? undefined,
            });
            return uploaded;
        },
        [uploadPicked, brandId, contentId]
    );

    /**
     * An asset chosen from the library becomes this content's media.
     *
     * Converted to an `Attachment` rather than stored as a reference: the whole
     * publish pipeline, every preview and the slide strip read attachments, and
     * a second shape meaning the same thing is how a preview and an export come
     * to disagree. The library row stays where it is — the same asset can be on
     * two posts, which is the point.
     */
    const attachmentFor = useCallback((asset: IAsset): Attachment => {
        if (asset.kind === "video") {
            // Both urls get the same value: the library stores one playable
            // url, and `videoUrlOf` picks per platform from a pair that an
            // upload happens to have. Giving it one url it can always use beats
            // leaving the iOS branch empty.
            return { type: "video", playUrl: asset.url, appleUrl: asset.url };
        }
        return {
            type: "image",
            imageUrl: asset.url,
            ...(asset.thumbUrl ? { thumbUrl: asset.thumbUrl } : {}),
        };
    }, []);

    const handleLibraryPick = useCallback(
        (picked: IAsset[]) => {
            if (!picked.length) return;
            setError(null);
            // The same cap as the upload path. The library panel can hand
            // over several at once, and Instagram drops everything past the
            // tenth child without a word, so the surplus is turned away here
            // rather than at publish — see remainingAssetSlots.
            const next = picked.map(attachmentFor);
            if (!spec.multi) {
                onAttachmentsChange([next[0]]);
                setPickedLane("upload");
                track("content_media_from_library", {
                    count: 1,
                    sources: Array.from(new Set(picked.map((a) => a.source))).join(","),
                });
                return;
            }
            const slots = remainingAssetSlots(contentType, attachments.length);
            const taken = Number.isFinite(slots) ? next.slice(0, slots) : next;
            if (!taken.length) {
                setError(
                    `A carousel holds ${MEDIA_SPEC[contentType].maxAssets} slides. Remove one to add another.`
                );
                return;
            }
            onAttachmentsChange([...attachments, ...taken]);
            setPickedLane("upload");
            if (taken.length < next.length) {
                setError(
                    `Added ${taken.length} — a carousel holds ${MEDIA_SPEC[contentType].maxAssets} slides.`
                );
            }
            track("content_media_from_library", {
                count: taken.length,
                sources: Array.from(new Set(picked.map((a) => a.source))).join(","),
            });
        },
        [attachmentFor, attachments, contentType, spec.multi, onAttachmentsChange]
    );

    /** Returns true when at least one asset was uploaded. */
    const handleUpload = useCallback(async (): Promise<boolean> => {
        setError(null);
        try {
            if (spec.multi) {
                // ⚠️ How many MORE will fit, not how many exist. A carousel
                // stops at ten on Instagram, which publishes the first ten
                // children and ignores the rest IN SILENCE — so the eleventh
                // must never be picked, rather than be arranged, looked at,
                // and quietly not published. 0 means full.
                const slots = remainingAssetSlots(contentType, attachments.length);
                if (slots <= 0) {
                    setError(
                        `A carousel holds ${MEDIA_SPEC[contentType].maxAssets} slides. Remove one to add another.`
                    );
                    return false;
                }
                // ⚠️ pickerMediaType, NOT spec.kind. For a carousel this is
                // "all", so the gallery shows video files too — without it a
                // motion slide could not be added by hand at all, because the
                // picker never offered one. See media-spec.ts.
                const picked = await pickMediaMulti(
                    pickerMediaType(contentType),
                    Number.isFinite(slots) ? slots : 0
                );
                if (!picked.length) return false;

                const valid = picked.filter((p) => !aspectError(contentType, p.width, p.height, p.type));
                if (!valid.length) {
                    setError(aspectError(contentType, picked[0].width, picked[0].height, picked[0].type));
                    return false;
                }

                // ⚠️ CLAMPED HERE, not only at the picker.
                //
                // `slots` goes to pickMediaMulti as its selectionLimit, and
                // on native that is enough. On WEB it is not: expo-image-
                // picker's web implementation ignores selectionLimit
                // entirely — it only sets `multiple` on the <input> — so a
                // brand on the web app could select fourteen files for an
                // empty carousel and attach all fourteen. They would then be
                // arranged, looked at, and quietly not published, because
                // Instagram takes the first ten and ignores the rest without
                // comment. The library path beside this one already clamps;
                // this is the same rule on the upload path.
                const room = Number.isFinite(slots) ? Math.max(slots, 0) : valid.length;
                const takeable = valid.slice(0, room);
                if (!takeable.length) {
                    setError(
                        `A carousel holds ${MEDIA_SPEC[contentType].maxAssets} slides. Remove one to add another.`
                    );
                    return false;
                }

                setUploading(true);
                const uploaded = await Promise.all(takeable.map(uploadAndFile));
                onAttachmentsChange([...attachments, ...uploaded]);

                const overflow = valid.length - takeable.length;
                if (overflow > 0) {
                    setError(
                        `Added ${takeable.length} — a carousel holds ${MEDIA_SPEC[contentType].maxAssets} slides.`
                    );
                }
                const skipped = picked.length - valid.length;
                if (skipped > 0 && overflow === 0) {
                    // "slides", not "images": one of them may have been a video.
                    setError(
                        `${skipped} ${skipped === 1 ? "slide was" : "slides were"} skipped — slides need ${spec.aspectLabel}.`
                    );
                }
                return true;
            }

            const cropAspect = spec.aspectRatios[0] ? parseAspectRatio(spec.aspectRatios[0]) : undefined;
            const picked = await pickMedia(pickerMediaType(contentType), cropAspect);
            if (!picked) return false;

            const ratioError = aspectError(contentType, picked.width, picked.height, picked.type);
            if (ratioError) {
                setError(ratioError);
                return false;
            }

            setUploading(true);
            const uploaded = await uploadAndFile(picked);
            onAttachmentsChange([uploaded]);
            return true;
        } catch (e) {
            setError("Upload failed. Please try again.");
            return false;
        } finally {
            setUploading(false);
        }
    }, [attachments, contentType, spec.kind, spec.multi, spec.aspectLabel, spec.aspectRatios, uploadAndFile, onAttachmentsChange]);


    // Picking the upload lane goes straight to the picker — a card that opens a
    // panel with one more button in it is a wasted step. Backing out of the
    // picker without choosing anything returns to the chooser.
    const pickLane = useCallback(
        async (next: MediaLane) => {
            // The lanes are mutually exclusive, so this is the cheapest read
            // there is on how people actually make media. Which APPROACH they
            // then take is a separate, finer-grained event on the composer —
            // this one only says AI-made versus their own file.
            track("content_media_lane_picked", { lane: next });
            // ── "Design with AI" leaves this page ────────────────────────
            // It used to open a composer in place, on the reasoning that a
            // brief belongs beside the caption it describes. That held while
            // a design was one HTML document. Design Studio v3 is a film: a
            // brief, a scene timeline, a layer tree, an inspector and a chat
            // that edits one element at a time. None of that fits in a
            // section of a form, and half of it reimplemented here would be
            // a second, worse studio.
            //
            // So the post hands the whole job over and shows the result.
            // `pickedLane` is deliberately NOT set: we are navigating away,
            // and if that fails the chooser is the honest thing to be looking
            // at rather than an empty design lane.
            if (next === "design") {
                onOpenDesign();
                return;
            }
            setPickedLane(next);
            if (next === "upload") {
                const added = await handleUpload();
                if (!added) setPickedLane((cur) => (cur === "upload" ? null : cur));
            }
        },
        [handleUpload, onOpenDesign]
    );

    const removeAt = useCallback(
        (index: number) => onAttachmentsChange(attachments.filter((_, i) => i !== index)),
        [attachments, onAttachmentsChange]
    );

    const moveBy = useCallback(
        (index: number, dir: -1 | 1) => {
            const target = index + dir;
            if (target < 0 || target >= attachments.length) return;
            const next = [...attachments];
            [next[index], next[target]] = [next[target], next[index]];
            onAttachmentsChange(next);
        },
        [attachments, onAttachmentsChange]
    );

    const handleClear = useCallback(() => {
        setPickedLane(null);
        setError(null);
        onClearMedia();
    }, [onClearMedia]);

    const uploadLabel = spec.multi
        ? "Upload slides"
        : spec.kind === "video"
            ? "Upload a video"
            : "Upload an image";

    // ── Previews ─────────────────────────────────────────────────────────────
    /**
     * The carousel strip.
     *
     * `editable` stays a parameter although only the upload lane calls it
     * now: it is what puts the remove cross on each tile, and the two
     * callers it once had wanted different answers. A film's slides are
     * not removable one at a time — the film is one thing.
     */
    const renderSlides = (editable: boolean) => {
        const tileAspect = previewAspect(contentType);
        const tileW = xl ? 150 : 128;
        const step = tileW + 12; // tile + carousel gap
        const canPrev = stripX > 2;
        const canNext = stripContentW - stripViewW - stripX > 2;
        const overflows = stripContentW > stripViewW + 2;
        const scrollBy = (dir: -1 | 1) => {
            const next = Math.max(
                0,
                Math.min(stripX + dir * step * 2, Math.max(stripContentW - stripViewW, 0))
            );
            stripRef.current?.scrollTo({ x: next, animated: true });
        };

        return (
            <View style={styles.stripWrap}>
            <ScrollView
                ref={stripRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.carousel}
                scrollEventThrottle={16}
                onScroll={(e) => setStripX(e.nativeEvent.contentOffset.x)}
                onLayout={(e) => setStripViewW(e.nativeEvent.layout.width)}
                onContentSizeChange={(w) => setStripContentW(w)}
            >
                {attachments.map((a, i) => {
                    const isVideo = isVideoAttachment(a);
                    const vUrl = isVideo ? videoUrlOf(a) : null;
                    const canPreview = isVideo ? !!vUrl : !!a.imageUrl;
                    return (
                        <View key={`${a.imageUrl ?? a.playUrl ?? "a"}-${i}`} style={styles.slideCol}>
                            <Pressable
                                style={[
                                    styles.slideTile,
                                    { width: tileW, aspectRatio: tileAspect },
                                ]}
                                onPress={canPreview ? () => openPreview(a) : undefined}
                                disabled={!canPreview}
                                accessibilityLabel={`Preview slide ${i + 1}`}
                            >
                                {isVideo ? (
                                    vUrl ? (
                                        <VideoSurface
                                            source={{ uri: vUrl }}
                                            style={styles.fill}
                                            resizeMode={ResizeMode.COVER}
                                            shouldPlay={false}
                                            isMuted
                                            useNativeControls={false}
                                        />
                                    ) : (
                                        <View style={styles.mediaFallback}>
                                            <FontAwesomeIcon icon={faPlay} size={18} color={colors.textSecondary} />
                                        </View>
                                    )
                                ) : a.imageUrl ? (
                                    // Prefer the render worker's WebP thumbnail:
                                    // these tiles are ~128px and the render is
                                    // 1080px. Falls back for uploads and for
                                    // anything rendered before thumbnails.
                                    <Image
                                        source={{ uri: a.thumbUrl ?? a.imageUrl }}
                                        style={styles.fill}
                                        resizeMode="cover"
                                    />
                                ) : (
                                    <View style={styles.mediaFallback}>
                                        <FontAwesomeIcon icon={faImage} size={18} color={colors.textSecondary} />
                                    </View>
                                )}

                                <View style={styles.orderBadge}>
                                    <Text style={styles.orderBadgeText}>{i + 1}</Text>
                                </View>

                                {editable && !readOnly ? (
                                    <Pressable
                                        style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
                                        onPress={(e) => {
                                            e.stopPropagation();
                                            removeAt(i);
                                        }}
                                        accessibilityLabel={`Remove slide ${i + 1}`}
                                    >
                                        <FontAwesomeIcon icon={faXmark} size={11} color={colors.onPrimary} />
                                    </Pressable>
                                ) : null}
                            </Pressable>

                            {editable && !readOnly && attachments.length > 1 ? (
                                <View style={styles.reorderRow}>
                                    <Pressable
                                        style={({ pressed }) => [styles.reorderBtn, pressed && styles.pressed]}
                                        onPress={() => moveBy(i, -1)}
                                        disabled={i === 0}
                                    >
                                        <FontAwesomeIcon
                                            icon={faChevronLeft}
                                            size={11}
                                            color={i === 0 ? colors.textSecondary : colors.primary}
                                        />
                                    </Pressable>
                                    <Pressable
                                        style={({ pressed }) => [styles.reorderBtn, pressed && styles.pressed]}
                                        onPress={() => moveBy(i, 1)}
                                        disabled={i === attachments.length - 1}
                                    >
                                        <FontAwesomeIcon
                                            icon={faChevronRight}
                                            size={11}
                                            color={i === attachments.length - 1 ? colors.textSecondary : colors.primary}
                                        />
                                    </Pressable>
                                </View>
                            ) : null}

                        </View>
                    );
                })}
            </ScrollView>

            {/* Arrows, not just scroll. A horizontal ScrollView is reachable with
                a trackpad but NOT with a plain mouse wheel, so without these every
                slide past the visible ones is unreachable for a large share of
                desktop users. Shown only when the strip actually overflows, and
                each side hides at its end so they never lie about what's there. */}
            {overflows && canPrev ? (
                <Pressable
                    style={({ pressed }) => [styles.stripArrow, styles.stripArrowLeft, pressed && styles.pressed]}
                    onPress={() => scrollBy(-1)}
                    accessibilityRole="button"
                    accessibilityLabel="Previous slides"
                >
                    <FontAwesomeIcon icon={faChevronLeft} size={13} color={colors.text} />
                </Pressable>
            ) : null}
            {overflows && canNext ? (
                <Pressable
                    style={({ pressed }) => [styles.stripArrow, styles.stripArrowRight, pressed && styles.pressed]}
                    onPress={() => scrollBy(1)}
                    accessibilityRole="button"
                    accessibilityLabel="More slides"
                >
                    <FontAwesomeIcon icon={faChevronRight} size={13} color={colors.text} />
                </Pressable>
            ) : null}
            </View>
        );
    };

    // ── Lane bodies ─────────────────────────────────────────────────────

    /**
     * This post's Design Studio v3 film.
     *
     * Everything below in `renderDesignLane` is v2: a single HTML revision
     * previewed in a frame on this page, with a render bar and a composer
     * beside it. A v3 film is not edited here at all, so this branch has one
     * job — show what the post has, and offer the way back into the studio.
     *
     * Two states, and the empty one is deliberately NOT a spinner. A design
     * is linked to the post the instant it is created and may be written
     * minutes later, or never — somebody who opens the studio, looks, and
     * comes back has a linked design and no film. The post cannot see whether
     * a job is running: nothing mirrors `authorStatus` here, and mirroring it
     * would mean a write on every authoring transition instead of the one
     * chokepoint this pointer has. So the post says what it KNOWS — there is
     * a design and nothing in it yet — rather than animating a claim that
     * work is in progress, which is a claim it cannot withdraw. The studio is
     * where writing is watched, and this says so.
     */
    const renderV3Film = (ref: IContentDesignV3Ref) => {
        // The design's own canvas when it has one, because a film authored at
        // 16:9 inside a 9:16 box is letterboxed twice. Falls back to the
        // content type's ratio, which is what the design was created at.
        // Which of the two stand-ins for the film to draw, and why one
        // beats the other: components/contents/detail/design-v3.ts.
        // What this design produced, which is no longer always a film: a
        // carousel draws its slides and a still draws an image. Keyed on the
        // attachments the export wrote, with the URL as a backstop — the
        // reasoning, and the MediaError 4 this prevents, is on
        // designMediaToShow in design-v3.ts.
        const show = designMediaToShow(ref, attachments, spec.multi);
        const aspect =
            ref.width && ref.height ? ref.width / ref.height : previewAspect(contentType);
        const w = Math.max(Math.min(stageWidth || MAX_PREVIEW_H * aspect, MAX_PREVIEW_H * aspect), 0);
        const h = aspect > 0 ? w / aspect : 0;

        // The second way into the studio, shown once the post HAS a film.
        // It opens through exactly the same lookup as the lane card, so it
        // waits exactly as long and needs to say so in the same way.
        const openBtn = (label: string) => (
            <Pressable
                style={({ pressed }) => [
                    styles.laneBtn,
                    pressed && styles.pressed,
                    openingDesign && styles.laneBtnBusy,
                ]}
                onPress={onOpenDesign}
                disabled={openingDesign}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!openingDesign, busy: !!openingDesign }}
                accessibilityLabel={openingDesign ? "Opening Design Studio" : label}
            >
                {openingDesign ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                    <FontAwesomeIcon icon={faWandMagicSparkles} size={12} color={colors.primary} />
                )}
                <Text style={styles.laneBtnText}>{openingDesign ? "Opening…" : label}</Text>
            </Pressable>
        );

        return (
            <>
                {show.kind === "slides" ? (
                    /* A carousel shows every slide. Not editable: the design
                       owns this media, so a slide is removed by changing the
                       design, not by deleting a file the next export would
                       put back. */
                    renderSlides(false)
                ) : show.kind === "photo" && w > 0 && h > 0 ? (
                    /* A photograph, in an image element. A `<video>` pointed
                       at a PNG decodes to nothing at all — see
                       designMediaToShow. */
                    <View style={[styles.v3Render, { width: w, height: h }]}>
                        <Image
                            source={{ uri: show.url }}
                            style={styles.fill}
                            resizeMode="contain"
                            accessibilityLabel="This post's photograph"
                        />
                    </View>
                ) : show.kind === "render" && w > 0 && h > 0 ? (
                    /* The RENDER wins over the player when there is one.
                       Both show the film, but only the render is the file
                       that publishes — so showing it is also the honest
                       answer to "is this post ready to go out?". It plays
                       with its own controls, like any other video on a
                       post, because that is what it now is. */
                    <View style={[styles.v3Render, { width: w, height: h }]}>
                        <VideoSurface
                            source={{ uri: show.url }}
                            style={styles.fill}
                            resizeMode={ResizeMode.CONTAIN}
                            shouldPlay={false}
                            useNativeControls
                        />
                    </View>
                ) : show.kind === "player" && w > 0 && h > 0 ? (
                    <DesignFilmFrame
                        previewUrl={show.url}
                        width={w}
                        height={h}
                        label="This post's film"
                    />
                ) : (
                    <View style={styles.generating}>
                        <Text style={styles.generatingStep}>Nothing in it yet</Text>
                        <Text style={styles.generatingHint}>
                            This post has a design and no film in it. Open the studio to say
                            what it should be — it appears here as soon as it is written.
                        </Text>
                    </View>
                )}
                {!readOnly ? (
                    <View style={styles.laneActionRow}>
                        {openBtn(show.kind === "nothing" ? "Open Design Studio" : "Edit in Design Studio")}
                        {/* Unlinking, not deleting. The film keeps existing in
                            Design Studio — a design outlives the post it was
                            made for, which is the whole point of v3's schema
                            — so this takes it OFF the post rather than
                            destroying work. The label says which. */}
                        <Pressable
                            style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                            onPress={handleClear}
                            accessibilityRole="button"
                            accessibilityLabel="Take this design off the post"
                        >
                            <FontAwesomeIcon icon={faTrashCan} size={11} color={colors.textSecondary} />
                            <Text style={styles.clearBtnText}>Take it off this post</Text>
                        </Pressable>
                    </View>
                ) : null}
            </>
        );
    };

    /**
     * The design lane is the film, and nothing else.
     *
     * Three hundred lines stood here: a live HTML canvas, a render bar, a
     * paired DESIGN/RENDERED view, a timeline summary and a composer for
     * briefs. All of it served a v2 design — one HTML document stored under
     * this content — and all of it is gone with the editor that could open
     * one. A film is authored in Design Studio; this page shows it.
     */
    const renderDesignLane = () =>
        designV3Ref?.designId ? renderV3Film(designV3Ref) : null;

    /**
     * "Your media" — the brand's library, which is neither a lane nor a device
     * picker.
     *
     * It sits beside Upload rather than beside the two lane cards on purpose: a
     * file already in the library and a file on the phone end up in exactly the
     * same place, so offering the library as a third peer card would imply a
     * third kind of media. What it prevents is the thing it is worth a button
     * for — uploading the same product shot for the fourth time because the
     * previous three are only reachable from the posts they were used on.
     */
    const libraryBtn = () => (
        <Pressable
            style={({ pressed }) => [styles.laneBtn, pressed && styles.pressed]}
            onPress={() => setLibraryOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Choose from your media"
        >
            <FontAwesomeIcon icon={faPhotoFilm} size={12} color={colors.primary} />
            <Text style={styles.laneBtnText}>Your media</Text>
        </Pressable>
    );

    const renderUploadLane = () => (
        <>
            {hasMedia ? (
                spec.multi ? renderSlides(true) : <MediaAssetPreview
                        attachment={attachments[0]}
                        contentType={contentType}
                        maxHeight={MAX_PREVIEW_H}
                        onPress={openPreview}
                    />
            ) : null}

            {!readOnly ? (
                <View style={styles.laneActionRow}>
                    {spec.multi ? (
                        <Pressable
                            style={({ pressed }) => [styles.laneBtn, pressed && styles.pressed]}
                            onPress={handleUpload}
                            disabled={uploading}
                            accessibilityRole="button"
                            accessibilityLabel="Add slides"
                        >
                            {uploading ? (
                                <ActivityIndicator size="small" color={colors.primary} />
                            ) : (
                                <FontAwesomeIcon icon={faPlus} size={12} color={colors.primary} />
                            )}
                            <Text style={styles.laneBtnText}>{uploading ? "Uploading…" : "Add slides"}</Text>
                        </Pressable>
                    ) : (
                        <Pressable
                            style={({ pressed }) => [styles.laneBtn, pressed && styles.pressed]}
                            onPress={handleUpload}
                            disabled={uploading}
                            accessibilityRole="button"
                            accessibilityLabel={`Replace — ${uploadLabel.toLowerCase()}`}
                        >
                            {uploading ? (
                                <ActivityIndicator size="small" color={colors.primary} />
                            ) : (
                                <FontAwesomeIcon icon={faArrowUpFromBracket} size={12} color={colors.primary} />
                            )}
                            <Text style={styles.laneBtnText}>{uploading ? "Uploading…" : "Replace"}</Text>
                        </Pressable>
                    )}
                    {libraryBtn()}
                    {hasMedia ? (
                        <Pressable
                            style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                            onPress={handleClear}
                            accessibilityRole="button"
                            accessibilityLabel={clearLabelFor("upload", contentType)}
                        >
                            <FontAwesomeIcon icon={faTrashCan} size={11} color={colors.textSecondary} />
                            <Text style={styles.clearBtnText}>{clearLabelFor("upload", contentType)}</Text>
                        </Pressable>
                    ) : null}
                </View>
            ) : null}
        </>
    );

    const renderBody = () => {
        if (!lane) {
            // Locked + empty: there is nothing to show and nothing to do, so say
            // so in one line rather than rendering a large dead placeholder.
            if (readOnly) {
                return (
                    <Text style={styles.lockedEmpty}>
                        {spec.multi ? "No slides on this content." : `No ${spec.kind} on this content.`}
                    </Text>
                );
            }
            return (
                <>
                    <MediaLaneCards contentType={contentType} onPick={pickLane} busyLane={openingDesign ? "design" : null} />
                    <View style={styles.laneActionRow}>{libraryBtn()}</View>
                </>
            );
        }
        return (
            <>
                {laneControl()}
                {lane === "design" ? renderDesignLane() : renderUploadLane()}
            </>
        );
    };

    /**
     * What the two cards become once one is picked: a control at the top of the
     * section, with the other lane one tap away.
     *
     * Only while the lane is still reversible. Once media exists the lane is a
     * fact about the content, not a preference — switching would have to throw
     * work away, and "Clear" already says that honestly.
     */
    const laneControl = () => {
        // Lifted into media-lane.ts and tested there: the rule is "has this
        // content got anything in it", every kind of media has to be named,
        // and forgetting one leaves the pills up beside media that exists.
        const reversible = laneIsReversible({ hasMedia, designV3Ref, readOnly });
        if (!reversible) return null;
        const offered = lanesFor(contentType);
        if (offered.length < 2) return null;
        return (
            <View style={styles.laneControl}>
                {offered.map((l) => {
                    const active = l === lane;
                    return (
                        <Pressable
                            key={l}
                            style={({ pressed }) => [
                                styles.lanePill,
                                active && styles.lanePillActive,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => {
                                if (!active) pickLane(l);
                            }}
                            accessibilityRole="radio"
                            accessibilityState={{ selected: active }}
                            accessibilityLabel={l === "design" ? "Design with AI" : "Upload your own"}
                        >
                            <FontAwesomeIcon
                                icon={l === "design" ? faWandMagicSparkles : faArrowUpFromBracket}
                                size={11}
                                color={active ? colors.text : colors.textSecondary}
                            />
                            <Text style={[styles.lanePillText, active && styles.lanePillTextActive]}>
                                {l === "design" ? "Design with AI" : "Upload your own"}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
        );
    };

    return (
        <>
            {/* The heading names a REGION of the editor, exactly like CAPTION and
                HASHTAGS below it, so it is a section label outside the card —
                not a bold title inside one, which made a peer read as a
                different kind of thing. The ratio chip rides with it: it
                describes the section, not its contents. */}
            <SectionLabel
                right={
                    <>
                        {spec.aspectLabel ? (
                            <View style={styles.ratioChip}>
                                <Text style={styles.ratioChipText}>{spec.aspectLabel}</Text>
                            </View>
                        ) : null}
                    </>
                }
            >
                {spec.kind === "video" ? "VIDEO" : "VISUALS"}
            </SectionLabel>
            <View style={styles.card} onLayout={onStageLayout}>
                {renderBody()}

                {/* ── One tile per platform ────────────────────────────────
                    Under the stage rather than instead of it: the stage is
                    still what the post is, and these say where each
                    destination's own copy of it stands. Drawn only when they
                    genuinely differ — see platformMediaWorthShowing. */}
                {showPlatformTiles ? (
                    <PlatformMediaTiles
                        tiles={tiles}
                        onOpen={(t) => {
                            const first = t.attachments.find(
                                (a) => !!(a.imageUrl || a.playUrl || a.appleUrl)
                            );
                            if (!first) return;
                            const video = videoUrlOf(first);
                            if (first.imageUrl && !first.playUrl) {
                                setPreviewImageUrl(first.imageUrl);
                                setPreviewVideoUrl(null);
                            } else if (video) {
                                setPreviewVideoUrl(video);
                                setPreviewImageUrl(null);
                            } else {
                                return;
                            }
                            setPreviewOpen(true);
                        }}
                    />
                ) : null}

                {error ? <Text style={styles.errorText}>{error}</Text> : null}

                <AssetsPanel
                    visible={libraryOpen}
                    onClose={() => setLibraryOpen(false)}
                    onPick={(asset) => handleLibraryPick([asset])}
                    // Several at a time only where several can land: on a
                    // single-image post the second pick would replace the first.
                    onPickMany={spec.multi ? handleLibraryPick : undefined}
                    // A carousel takes both — the library must offer the
                    // videos too, or a motion slide can only ever arrive from
                    // a design export.
                    kinds={acceptedAssetKinds(contentType) as AssetKind[]}
                />

                {previewOpen ? (
                    <AssetPreviewModal
                        previewImage={previewOpen}
                        previewImageUrl={previewImageUrl}
                        previewVideoUrl={previewVideoUrl}
                        setPreviewImage={setPreviewOpen}
                        theme={theme}
                    />
                ) : null}
            </View>
        </>
    );
};

function useStyles(colors: ReturnType<typeof Colors>) {
    return StyleSheet.create({
        card: {
            backgroundColor: colors.card,
            borderRadius: 14,
            padding: 16,
            gap: 14,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 8,
            shadowOpacity: 0.07,
            elevation: 3,
        },
        timelineCard: {
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 12,
            padding: 16,
            borderRadius: 14,
            backgroundColor: colors.tag,
        },
        iconBadge: {
            width: 38,
            height: 38,
            borderRadius: 11,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.card,
        },
        timelineBody: { flex: 1, gap: 4 },
        genStrip: {
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            padding: 12,
            borderRadius: 12,
            backgroundColor: colors.tag,
        },
        genStripText: {
            flex: 1,
            fontSize: fs(12),
            lineHeight: lh(17),
            color: colors.textSecondary,
        },
        clipLanded: { gap: 10 },
        clipFrame: {
            alignSelf: "center",
            borderRadius: 12,
            overflow: "hidden",
            backgroundColor: colors.black ?? "#000",
        },
        clipFill: { width: "100%", height: "100%" },
        clipOpen: {
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            alignSelf: "flex-start",
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 10,
            backgroundColor: colors.tag,
        },
        clipOpenText: {
            fontSize: fs(12),
            lineHeight: lh(17),
            fontWeight: "600",
            color: colors.primary,
        },
        timelineTitle: {
            fontSize: fs(14),
            lineHeight: lh(19),
            fontWeight: "800",
            color: colors.text,
        },
        timelineSub: {
            fontSize: fs(12),
            lineHeight: lh(17),
            color: colors.textSecondary,
        },
        ratioChip: {
            paddingHorizontal: 10,
            paddingVertical: 3,
            borderRadius: 7,
            backgroundColor: colors.aliceBlue,
        },
        ratioChipText: {
            fontSize: fs(11),
            fontWeight: "700",
            letterSpacing: 0.4,
            color: colors.primary,
        },

        // Previews are shaped by aspectRatio, never by a fixed height.
        previewBox: {
            alignSelf: "center",
            width: "100%",
            borderRadius: 12,
            overflow: "hidden",
            backgroundColor: colors.tag,
            alignItems: "center",
            justifyContent: "center",
        },
        fill: {
            width: "100%",
            height: "100%",
        },
        v3Render: {
        borderRadius: 12,
        overflow: "hidden",
        backgroundColor: "#000",
    },
    mediaFallback: {
            flex: 1,
            width: "100%",
            alignItems: "center",
            justifyContent: "center",
        },
        playOverlay: {
            ...StyleSheet.absoluteFillObject,
            alignItems: "center",
            justifyContent: "center",
        },
        playBadge: {
            width: 56,
            height: 56,
            borderRadius: 28,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.backdropStrong,
        },

        canvasWrap: {
            alignItems: "center",
        },
        // Sized to the canvas and relatively positioned, so the overlay below
        // fills the design rather than the full-width centering wrapper.
        canvasFrame: {
            position: "relative",
            borderRadius: 10,
            overflow: "hidden",
        },
        // Sits over the design frame. Dimmed by default so the design still
        // reads, lifting on hover (web) / press.
        canvasOverlay: {
            ...StyleSheet.absoluteFillObject,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: 10,
        },
        canvasOverlayHovered: {
            backgroundColor: colors.backdrop,
        },
        canvasOverlayPressed: {
            backgroundColor: colors.backdrop,
            opacity: 0.85,
        },
        canvasBadge: {
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            paddingHorizontal: 13,
            paddingVertical: 9,
            borderRadius: 22,
            backgroundColor: colors.backdropStrong,
        },
        canvasBadgeText: {
            fontSize: fs(12),
            fontWeight: "700",
            color: colors.onPrimary,
        },
        // Design | Rendered, once both exist.
        pairRow: {
            flexDirection: "row",
            gap: 14,
        },
        pairCol: {
            flex: 1,
            minWidth: 0,
        },
        pairColStacked: {
            width: "100%",
        },
        pairStack: {
            gap: 18,
        },
        pairLabel: {
            fontSize: fs(11),
            fontWeight: "700",
            letterSpacing: 0.4,
            color: colors.textSecondary,
            marginBottom: 6,
        },
        pairCaption: {
            fontSize: fs(11),
            color: colors.textSecondary,
            textAlign: "center",
            marginTop: 7,
        },
        slideCountChip: {
            marginTop: 8,
            paddingHorizontal: 10,
            paddingVertical: 3,
            borderRadius: 7,
            backgroundColor: colors.tag,
        },
        slideCountText: {
            fontSize: fs(11),
            fontWeight: "700",
            color: colors.textSecondary,
        },

        carousel: {
            gap: 12,
            paddingVertical: 2,
        },
        stripWrap: {
            position: "relative",
            justifyContent: "center",
        },
        stripArrow: {
            position: "absolute",
            top: "50%",
            marginTop: -18,
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.card,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 8,
            shadowOpacity: 0.18,
            elevation: 4,
        },
        stripArrowLeft: {
            left: 2,
        },
        stripArrowRight: {
            right: 2,
        },
        slideCol: {
            alignItems: "center",
            gap: 6,
        },
        slideTile: {
            borderRadius: 12,
            overflow: "hidden",
            backgroundColor: colors.tag,
            alignItems: "center",
            justifyContent: "center",
        },
        orderBadge: {
            position: "absolute",
            bottom: 6,
            left: 6,
            minWidth: 22,
            height: 22,
            paddingHorizontal: 6,
            borderRadius: 11,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.primary,
        },
        orderBadgeText: {
            fontSize: fs(12),
            fontWeight: "800",
            color: colors.onPrimary,
        },
        reorderRow: {
            flexDirection: "row",
            gap: 8,
        },
        reorderBtn: {
            width: 34,
            height: 26,
            borderRadius: 8,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.tag,
        },
        removeBtn: {
            position: "absolute",
            top: 8,
            right: 8,
            width: 26,
            height: 26,
            borderRadius: 13,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: colors.backdropStrong,
        },

        laneControl: {
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 6,
            marginBottom: 12,
        },
        // ── The lane switch ──
        // Deliberately quiet. It used to be a filled primary pill, identical to
        // the approach tabs below it, so two rows of navigation shouted equally
        // — while the lane is a decision the user made a step ago and the
        // approach is the one in front of them. This is now a "you are here,
        // tap to go back" control: no fill on the inactive side, a soft one on
        // the active side, and no primary anywhere.
        lanePill: {
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingVertical: 5,
            paddingHorizontal: 10,
            borderRadius: 999,
            backgroundColor: "transparent",
        },
        lanePillActive: {
            backgroundColor: colors.tag,
        },
        lanePillText: {
            fontSize: fs(11.5),
            lineHeight: lh(15),
            fontWeight: "600",
            color: colors.textSecondary,
        },
        lanePillTextActive: {
            // Text colour, not onPrimary: the active lane now sits on a soft
            // tag fill rather than a primary one.
            color: colors.text,
        },
        laneActionRow: {
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            flexWrap: "wrap",
            gap: 10,
        },
        // Dimmed, not hidden: the label still has to be readable while it
        // waits, or the busy state is a flicker of empty space.
        laneBtnBusy: {
            opacity: 0.6,
        },
        laneBtn: {
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 9,
            borderRadius: 10,
            backgroundColor: colors.tag,
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 1 },
            shadowRadius: 3,
            shadowOpacity: 0.04,
            elevation: 1,
        },
        laneBtnText: {
            fontSize: fs(13),
            fontWeight: "700",
            color: colors.primary,
        },
        clearBtn: {
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            paddingHorizontal: 12,
            paddingVertical: 9,
            borderRadius: 10,
        },
        clearBtnText: {
            fontSize: fs(13),
            fontWeight: "600",
            color: colors.textSecondary,
        },

        laneLoading: {
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            paddingVertical: 28,
        },
        laneLoadingText: {
            fontSize: fs(13),
            fontWeight: "600",
            color: colors.textSecondary,
        },
        generating: {
            alignItems: "center",
            gap: 10,
            paddingVertical: 26,
            paddingHorizontal: 16,
        },
        generatingStep: {
            fontSize: fs(14),
            lineHeight: lh(19),
            fontWeight: "600",
            color: colors.text,
            textAlign: "center",
        },
        briefEcho: {
            alignSelf: "stretch",
            maxWidth: 460,
            width: "100%",
            marginHorizontal: "auto",
            backgroundColor: colors.tag,
            borderRadius: 10,
            paddingVertical: 10,
            paddingHorizontal: 12,
            gap: 4,
        },
        briefEchoLabel: {
            fontSize: fs(10),
            lineHeight: lh(13),
            fontWeight: "700",
            letterSpacing: 0.8,
            color: colors.textSecondary,
        },
        briefEchoText: {
            fontSize: fs(12.5),
            lineHeight: lh(18),
            color: colors.text,
        },
        generatingHint: {
            fontSize: fs(11.5),
            lineHeight: lh(16),
            color: colors.textSecondary,
            textAlign: "center",
        },
        lockedEmpty: {
            fontSize: fs(13),
            lineHeight: lh(19),
            fontWeight: "600",
            color: colors.textSecondary,
        },
        errorText: {
            fontSize: fs(12),
            color: colors.toastError,
        },
        pressed: {
            opacity: 0.72,
        },
    });
}

export default MediaStage;
