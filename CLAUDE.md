# CLAUDE.md — trendly-brands

> **⚠️ Read the monorepo root before going further.**
> This file covers only `trendly-brands`-specific detail. For the complete picture
> of the entire Trendly platform — every micro-repo, shared architecture,
> domain model, auth flow, contract lifecycle, Notion preferences, and more —
> read the parent first:
>
> - **Full monorepo context**: `../CLAUDE.md`
> - **Knowledge graph** (keyword → exact file path, token-efficient lookups): `../.claude/knowledge-graph.json`
>
> When working across repos (e.g. mobile app + backend), always load `../CLAUDE.md`
> so you have the full picture before touching any code.

**Read this before touching any code in this project.**
This file was migrated from `.cursor/rules/` and is the authoritative context for all AI-assisted work in this repo.

Reference plans for complex features: `.claude/plans/`

---

## Project Overview

**trendly-brands** is the React Native (Expo) app for **brand managers** on the Trendly platform.
It is a cross-platform app (iOS + Android + Web via expo-router).

- **Bundle ID**: `@idiv__trendly-brands`
- **Stack**: React Native 0.81 + Expo SDK 54 + Expo Router 6 + TypeScript
- **Extra libs (brands-only)**: `@dnd-kit` (drag & drop), GrowthBook feature flags
- **Payments**: no native payment SDK. The backend issues a Razorpay Payment Link (`shortUrl`); native opens it in an in-app browser (`expo-web-browser`), web uses checkout.js. `react-native-razorpay` was removed so iOS App Review sees no in-app payment module.

---

## UI Styling Rules — ALWAYS APPLY

These rules apply to every UI component touched or created in this project. Check against these before finishing any UI work.

### Color and Theme
- **Never** use hardcoded colors (`#hex`, `rgb()`, named CSS colors) in components.
- **Always** derive the palette: `const theme = useTheme(); const colors = Colors(theme);`
- Reuse existing color keys from `shared-uis/constants/Colors.ts` before adding any new key.
- Add new keys only when truly required — keep them aligned with the platform's professional visual tone.
- Every new or updated UI **must** look correct in both **light and dark** themes.

### Typography — never hardcode a raw `fontSize`
The desktop web sizes in this app are correct. The same absolute pixel values on
a phone are too small to read comfortably — which is what `constants/Typography.ts`
reconciles.

- **`fs(n)`** wraps every `fontSize`, **`lh(n)`** every `lineHeight`, and
  **`fbox(n)`** the fixed `height`/`width` of a box that exists *only* to hold
  text (a count badge, a pill, an avatar initial). Leave icon buttons,
  thumbnails and image avatars alone — those are layout, not type.
- All three are **identity functions on desktop web**: `fs(13)` is literally
  `13` there. Wrapping a style can never change the desktop rendering, so there
  is no reason not to wrap it.
- On native — and on a phone-width web viewport — they apply a front-loaded
  ramp: `9–10 → 12`, `11–14 → +2`, `15–20 → +1`, `21+` unchanged. The gain lands
  where legibility actually suffers without blowing out display type.

```ts
fontSize: fs(13), lineHeight: lh(19),   // ✅
fontSize: 13, lineHeight: 19,           // ❌
```

A `compact` / `isCompact` prop means *"the docked desktop panel is narrow"*. It
must **not** shrink type on a phone, where that panel is full-screen anyway —
see the `&& !IS_MOBILE_TYPE` pattern in `AIChatPanel` / `MarkdownMessage`.

**Carve-out — `studio/` is exempt.** `studio/` is the web Design Studio: a
separate Vite + DOM React app built on `@hyperframes/studio`, with its own
`package.json` and `tsconfig.json`. `fs()` / `lh()` / `fbox()` are React
Native helpers and have no meaning there — type scales through HyperFrames'
own theme tokens. Do not import `constants/Typography.ts` into `studio/`,
and do not flag a raw `fontSize` inside it. Everywhere else in this app the
rule above still holds.

`constants/__tests__/Typography.test.ts` locks the web-identity contract in.
Currently applied across `components/{content-calendar,content-strategy,contents,shared,ai,rich-text-editor}`,
the `(content)` routes, and the billing/sharing widgets they embed.

### Responsive Layout
- Use `useBreakpoints()` for `xl` (desktop) vs `!xl` (mobile) layout decisions.
- Use `useBreakpoints().width` for constrained responsive width values.
- **Do not** use `Dimensions.get("window")` directly inside components for responsive layout.
- For module-level utility code (where hooks can't be used), use `getConstrainedWidth()` / `getConstrainedHeight()` from `shared-libs/contexts/mobile-layout-context.provider.tsx`.

### Depth & Separation — Shadows over Borders
**Never use borders to create visual separation between UI elements.** Borders look dated. Use shadows and background contrast instead.

#### Rules
- **No `borderWidth`, `borderTopWidth`, `borderBottomWidth`, `borderLeftWidth`, `borderRightWidth` for structural separation.** This includes panel dividers, section headers, toolbar dividers, card outlines, and input field outlines.
- **Cards and list items** lift off the surface with a shadow, not a box border:
  ```ts
  shadowColor: "#000", shadowOffset: { width: 0, height: 2 },
  shadowRadius: 8, shadowOpacity: 0.07, elevation: 3,
  ```
- **Panel dividers** (e.g. left/right split layouts): give the elevated panel a directional shadow toward the lower panel. Example — chat panel on the right casting a shadow leftward:
  ```ts
  shadowColor: "#000", shadowOffset: { width: -6, height: 0 },
  shadowRadius: 16, shadowOpacity: 0.07, elevation: 8,
  ```
- **Toolbars and sticky headers** cast a downward shadow over the content below:
  ```ts
  shadowColor: "#000", shadowOffset: { width: 0, height: 3 },
  shadowRadius: 8, shadowOpacity: 0.07, elevation: 3,
  ```
- **Floating input areas** (fixed at screen bottom) cast an upward shadow:
  ```ts
  shadowColor: "#000", shadowOffset: { width: 0, height: -4 },
  shadowRadius: 8, shadowOpacity: 0.05, elevation: 4,
  ```
- **Input fields** use `backgroundColor: colors.tag` (a subtle off-white/off-black depending on theme) instead of a border to signal interactivity. Add a micro shadow:
  ```ts
  backgroundColor: colors.tag,
  shadowColor: "#000", shadowOffset: { width: 0, height: 1 },
  shadowRadius: 3, shadowOpacity: 0.04, elevation: 1,
  ```
- **Primary/CTA buttons** get a coloured shadow matching `colors.primary` to feel tactile:
  ```ts
  shadowColor: colors.primary, shadowOffset: { width: 0, height: 4 },
  shadowRadius: 12, shadowOpacity: 0.35, elevation: 4,
  ```
- **Active items** (selected state in a list) use `backgroundColor: colors.primary` + a primary-coloured shadow — no border highlight needed.
- **Accent stripes** (e.g. quote callouts, attachment chips) — use a narrow `<View>` with a background colour instead of `borderLeftWidth`:
  ```tsx
  // ✅ Do this
  <View style={{ flexDirection: "row", overflow: "hidden", borderRadius: 10 }}>
    <View style={{ width: 4, backgroundColor: colors.primary }} />
    <View style={{ flex: 1, padding: 10 }}><Text>...</Text></View>
  </View>

  // ❌ Not this
  <View style={{ borderLeftWidth: 3, borderLeftColor: colors.primary }}>
  ```
- **Slide-in drawers and modals** cast a large directional shadow toward the page content they overlay — no border needed on the edge.

#### Exceptions — when a border IS acceptable
- Form inputs showing a **validation error** may use a coloured `borderWidth: 1.5` with `borderColor: colors.error` to indicate the problem field.
- Decorative **dashed or dotted outlines** (e.g. upload drop zones) where the dashed pattern itself is the affordance.

### Stylesheet Structure
- Keep `StyleSheet.create(...)` at the **bottom** of the file — never at the top or mid-file.
- Keep styles **colocated** in the same file as the component — no external stylesheet files.
- **No inline style objects** in JSX (no `style={{ marginTop: 8 }}`). Put them in `StyleSheet`.

### Quick Pattern (copy this)
```tsx
const theme = useTheme();
const colors = Colors(theme);
const { xl, width } = useBreakpoints();
const styles = useStyles(colors, xl, width);
```

The bottom-of-file `useStyles` helper already wraps its body in `useMemo`, so it
is itself a hook. Call it **directly** at the top level of the component.

### ⛔ NEVER do this — `useMemo(() => useStyles(...))`

```tsx
// ❌ WRONG — violates Rules of Hooks at runtime
const styles = useMemo(() => useStyles(colors), [colors]);
```

Why this is wrong:
- `useStyles` is a hook (starts with `use`, calls `useMemo` inside).
- Wrapping it in another `useMemo` calls a hook **inside** a hook → React throws:
  `Do not call Hooks inside useEffect(...), useMemo(...), or other built-in Hooks.`
- The memoisation is already done **inside** `useStyles` itself — the outer
  `useMemo` is also redundant.

✅ Correct:
```tsx
const styles = useStyles(colors);
// or with multiple args
const styles = useStyles(colors, xl, width);
```

This applies to **every** new component AND to any component you touch — if you
see the old `useMemo(() => useStyles(...))` form anywhere, fix it to the direct
call as part of the change.

### ⛔ Animated.View — do NOT mix native and JS-driven props

If an `Animated.View` animates **any layout prop** (`width`, `height`, `top`,
`left`, `margin*`, `padding*`, etc.) those values **cannot** use
`useNativeDriver: true` — the native animation module does not support them and
throws `Style property 'width' is not supported by native animated module`.

Rules:
- If the same `Animated.View` animates a layout prop and a transform/opacity,
  **all** the `Animated.Value`s feeding it must use `useNativeDriver: false`.
- Only use `useNativeDriver: true` when the view animates exclusively
  `transform` and/or `opacity`.
- If you need both (e.g. smooth `translateX` + animated `width`), either:
  1. Use one shared JS driver (`useNativeDriver: false` on both), OR
  2. Split into two nested `Animated.View`s — outer animates `width` (JS),
     inner animates `transform` (native).

### Self-Check Before Finishing UI Work
- [ ] Colors come from `Colors(theme)` tokens — zero hardcoded hex/rgb values
- [ ] Existing color tokens were preferred over adding new ones
- [ ] UI is correct in both light and dark themes
- [ ] Responsive behavior is correct for desktop (`xl`) and mobile (`!xl`)
- [ ] `StyleSheet.create(...)` is at the bottom of the file
- [ ] No inline style objects in JSX
- [ ] No external stylesheet imports
- [ ] No `borderWidth` / directional border used for visual separation — shadows used instead
- [ ] Input fields use `backgroundColor: colors.tag` (not a border) to signal interactivity
- [ ] Accent stripes use a `<View width={4}>` child element, not `borderLeftWidth`

---

## Project Structure

```
trendly-brands/
├── app/                    # Expo Router file-based routes
│   ├── (auth)/             # Login, signup, forgot-password, wrong-app
│   ├── (landing)/          # Pre-auth marketing screens (get-started, pricing, create-brand)
│   ├── (main)/
│   │   ├── (onboarding)/   # First-run brand setup + pay-wall
│   │   └── (drawer)/
│   │       ├── (tabs)/     # Bottom tabs: discover, collaborations, explore, messages, menu
│   │       └── (secondary)/ # Stack screens: applications, contracts, billing, CRM, etc.
│   │           └── (modal)/ # create-collaboration, edit-collaboration
│   └── (public)/           # Public: influencer profile, collaboration-application
├── components/             # Shared UI components
├── constants/              # Colors, CreateCollaborationForm, Industries, etc.
├── contexts/               # React contexts (auth, brand, collab, contract, chat, etc.)
├── types/                  # TypeScript types (Brand, Collaboration, Contract, etc.)
├── utils/                  # url.ts, date.ts, conversion.ts, router.ts, etc.
├── styles/                 # Shared style files (CollaborationCard, InfluencerCard, etc.)
├── hooks/                  # Custom hooks
├── shared-constants/       # Git submodule: contract-status.ts, app.ts, route-agreement.ts
├── shared-libs/            # Git submodule: shared business logic
└── shared-uis/             # Git submodule: shared UI components
```

---

## Key Contexts

| Context | File | Purpose |
|---|---|---|
| Auth | `contexts/auth-context.provider.tsx` | Firebase user + JWT token |
| Brand | `contexts/brand-context.provider.tsx` | Active brand data |
| Collaboration | `contexts/collaboration-context.provider.tsx` | Brand's collaborations |
| Contract | `contexts/contract-context.provider.tsx` | All contracts |
| Chat | `contexts/chat-context.provider.tsx` | Stream Chat client |
| Niche | `contexts/niche-context.provider.tsx` | Niche taxonomy |
| Notification | `contexts/notification-context.provider.tsx` | Push notifications |
| GrowthBook | `contexts/growthbook-context-provider.tsx` | Feature flags (web) |
| GrowthBook Native | `contexts/growthbook-context-provider.native.tsx` | Feature flags (native) |
| Transition | `contexts/transition-context.provider.tsx` | Screen transition state |
| FirebaseStorage | `contexts/firebase-storage-context.provider.tsx` | File uploads |

---

## Contract Flow

The contract lifecycle has **11 states (0–10)**. States, ownership, and the required UI for each are documented in:

`.claude/plans/users-contract-flow-parity.md` — state-by-state ownership matrix (brands = owner on states 0, 1, 3, 4, 6, 7; influencer = owner on 5, 9)

Contract status enum source of truth: `shared-constants/contract-status.ts`

ActionContainer pattern: `components/contracts/ActionContainer.tsx` — single state router for all contract action buttons, messages, and modal visibility. Do not inline API calls in UI components — keep them in `components/contracts/api/State_<n>_api.ts`.

---

## Shared Submodules (Read Before Editing)

These are **git submodules** shared with `trendly-users`. Changes here affect both apps.

| Path | Contents |
|---|---|
| `shared-constants/contract-status.ts` | ContractStatus enum — source of truth for all states |
| `shared-constants/app.ts` | Global app config (API base URL, etc.) |
| `shared-constants/route-agreement.ts` | KYC route agreement text |
| `shared-libs/` | Shared business logic, firestore models |
| `shared-uis/` | Shared UI components (including `Colors.ts`, `ContractActionsWithMessage`) |

---

## Build Commands

```bash
npm run ios           # Local iOS simulator
npm run android       # Local Android emulator
npm run web           # Web dev server (port 8082)
npm run build-ios     # EAS production iOS build → build/Trendly.ipa
npm run build-android # EAS production Android build → build/Trendly.aab
npm run submit-ios    # Submit to App Store
npm run submit-android-prod # Submit to Play Store
```

---

## Release Flow (OTA vs native)

The app ships JS-only changes over the air via EAS Update. CI decides per
platform by comparing the `expo-updates` fingerprint of HEAD against the
fingerprint of the last commit that was built and submitted, stored in
annotated **ledger tags**: `ota-base-{ios,android}-{dev,prod}`.

| branch | JS-only change | native-affecting change |
|---|---|---|
| `dev` | OTA → channel `development` | builds + submits inline in `release.yaml` |
| `master` | OTA → channel `production` | allocates a release tag; `native-release.yaml` builds it |

**Release tags** are `v<appVersion>`, with a numeric suffix on collision
(`v4.1.0`, `v4.1.0-2`, `v4.1.0-3`). Pushing one triggers `native-release.yaml`,
which **always builds and submits both platforms** — it deliberately does not
consult the ledger, because that is what makes manual tagging useful:

> Cut a tag by hand at any commit to seal the current JS bundle into a fresh
> store binary, even when nothing native changed.

### Workflow layout — where to make a change

| file | role |
|---|---|
| `release.yaml` | entry point for `dev`/`master` pushes; decides, publishes OTA, allocates release tags |
| `native-release.yaml` | entry point for `v*` tags; just supplies prod parameters |
| `native-build.yaml` | **reusable** — the only definition of "build a store binary and ship it" |
| `resolve-runtime.yaml` | **reusable** — the only definition of "what runtimeVersion does this commit produce" |

`native-build.yaml` is called four ways — {dev, prod} × {ios, android}. Anything
that varies is an input, so **a change to the build belongs there, once**. Do not
reintroduce per-platform or per-stage copies in the entry-point workflows.

⚠️ **Adding a new `EXPO_PUBLIC_*` bundle variable touches exactly two places:**
the build step in `native-build.yaml` and the `Publish OTA` step in
`release.yaml`. They must stay identical — a bundle published with different
values than the binary embeds is the core failure mode this system guards
against. (The web build in `deploy-action.yaml` is separate and independent.)

⚠️ A caller's workflow-level `env:` does **not** propagate into a reusable
workflow, which is why the Branch credentials are re-declared in each of
`native-build.yaml` and `resolve-runtime.yaml` rather than inherited.

### What forces a native build

Fingerprint inputs are **not** "app.json + package.json". Verified via
`npx expo-updates runtimeversion:resolve --platform android`, they are:
`expoConfig` (app.json incl. `version`), `packageJson:scripts` (**scripts only**,
not dependencies), `eas.json`, `.gitignore`, `.easignore`, `patches/`,
`plugins/*`, config-referenced assets (app icon, splash), the google-services
files, and the autolinking configs.

App JS, `components/`, `contexts/` and the three `shared-*` submodules are **not**
inputs — so submodule bumps correctly ship over the air.

`EXPO_PUBLIC_APP_STAGE` **is** an input, via `plugins/with-stage.js`, which puts
it on `extra.appStage`. That is deliberate: **dev and prod must never resolve to
the same runtimeVersion.** They used to, and the channel string baked into the
binary was then the only thing keeping a dev update off a production device —
one build promoted from the Play internal track, or a dev TestFlight build sent
to review, and production starts following `development`. `resolve-runtime.yaml`
asserts the two stages disagree on every run. Only a config-plugin **mod**
(Info.plist / AndroidManifest, as in `with-branch.js`) escapes the hash; anything
written to the public config does not.

⚠️ Editing the `scripts` block in `package.json` changes the fingerprint and
forces a native build. Keep it stable; pass variable values via env instead.

### Gotchas

- `google-services.json` **and** `GoogleService-Info.plist` must both exist
  wherever fingerprints are resolved for both platforms. A missing file silently
  drops a hash source and shifts the runtimeVersion, producing OTAs that reach
  nobody.
- The `ota-publish` npm script mirrors the `export $(cat .env.local | xargs) &&`
  prefix of the build scripts on purpose — the OTA bundle must bake in exactly
  what the store build bakes in. ⚠️ But `export` **beats the inherited value**,
  so whatever `ENV_LOCAL_FILE` carries wins over the workflow's `env:` block.
  That is how prod builds and prod OTAs came to ship as stage `dev` — dev
  Firestore database, dev websocket, Branch TEST keys — with nothing failing,
  because binary and bundle were wrong identically. Every step that runs one of
  those npm scripts now calls `scripts/sanitize-env-local.sh` first, which drops
  from `.env.local` any `EXPO_PUBLIC_*` key the step's own `env:` block declares.
  **Adding a new CI-owned `EXPO_PUBLIC_*` var needs no change there** — the
  script reads the live environment rather than a hardcoded list. The
  `ENV_LOCAL_FILE` secret should still stop carrying `EXPO_PUBLIC_APP_STAGE`,
  `EXPO_PUBLIC_WEBSOCKET_TRENDLY` and `EXPO_PUBLIC_FIRESTORE_DATABASE_ID`; until
  it does, every run warns.
- Rolling back: `eas update:republish` or `eas update:roll-back-to-embedded`.
  **Never** move or delete ledger tags to roll back — a rollback publishes at the
  same runtimeVersion, so the ledger stays valid, and touching it would force a
  spurious native build.
