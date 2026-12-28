# Mobile Nav Rework — Design tab, Menu as a right drawer, `(menu)` hub pages

> **Status:** implemented on `feature/mobile-menu-drawer` (2026-12-28). All
> four questions in §8 are answered there, with what was actually built.
>
> **Repo:** `trendly-brands` only. No backend, no submodule changes.
>
> **Applies to `!xl` (width < 1024) only.** The desktop/web `xl` layout and the
> native shell must come out of this change byte-for-byte equivalent in
> behaviour. See [§2 Hard constraints](#2-hard-constraints).

---

## 1. What is changing (the user's six asks)

| # | Change |
|---|---|
| 1 | In the bottom tab bar, **replace the "My Brand" (menu) tab with a "Design" tab**. |
| 2 | On the menu surface, **remove the "Design" quick-action chip** (it is now a tab). |
| 3 | **Tab order becomes** Strategy · Calendar · Content · **Design** · **Inbox** (Inbox last, Design fourth). |
| 4 | **The whole menu stops being a page and becomes a right-side drawer.** |
| 5 | **Every one of the five tab screens gets a menu (hamburger) icon at the far right of its header** that opens that drawer. |
| 6 | **Manage Brand / Grow / Influencer Led Campaigns stop drilling down inside the menu** and instead navigate to three new, distinct `(menu)/**` routes. Organization and everything else that already has its own page is untouched. |

---

## 2. Hard constraints

These are the things that break if the implementer is not careful. Treat each
as a review gate.

### 2.1 `xl` (desktop web) must not change at all

- The `xl` sidebar is a **completely separate component** —
  [`components/drawer-layout/DrawerMenuContentWeb.tsx`](../../components/drawer-layout/DrawerMenuContentWeb.tsx)
  (≈1800 lines), selected in
  [`DrawerMenuContent.tsx:11`](../../components/drawer-layout/DrawerMenuContent.tsx) by `if (xl)`.
  **Do not touch it, and do not touch its sub-drawer state**
  (`components/drawer-layout/sidebar-collapsed-context.tsx`).
- The bottom tab bar is already hidden on `xl` via
  `tabBarStyle: { display: xl ? "none" : "flex" }`
  ([`(tabs)/_layout.tsx:53`](<../../app/(main)/(drawer)/(tabs)/_layout.tsx>)).
  Adding/removing a `Tabs.Screen` therefore has **no visual effect on `xl`** —
  but it does change which routes exist, so see §2.3.
- The new header menu icon and the new drawer **must render `null` when `xl`**.
  Guard with `const { xl } = useBreakpoints()`. The `xl` sidebar already is the
  menu; a second one would be a duplicate.
- `components/menu/index.tsx` is only ever mounted on the `!xl` menu screen, so
  rewriting it is `xl`-safe — **except** that it reads `useBreakpoints()` today;
  keep that out of the new code rather than letting a stale `xl` branch linger.

### 2.2 Native (iOS/Android) must not regress

- **Animation driver.** The drawer animates `transform: translateX` **only**.
  That means `useNativeDriver: true` is correct and required for 60fps on
  native. **Never** animate `width`/`left`/`right` on the same `Animated.View`
  — the native animated module throws
  `Style property 'width' is not supported by native animated module`
  (see the standing rule in `trendly-brands/CLAUDE.md`).
  The precedent to copy verbatim is
  [`components/content-strategy/StrategiesDrawer.tsx:43-59`](../../components/content-strategy/StrategiesDrawer.tsx)
  — absolute overlay, `justifyContent: "flex-end"`, backdrop `Pressable`,
  `translateX` interpolated `320 → 0`, `useNativeDriver: true`.
- **Safe-area insets.** The drawer is an absolute overlay — it is *not* inside
  `AppLayout`'s `SafeAreaView`, so it owns its own `useSafeAreaInsets()`
  padding at top and bottom. `StrategiesDrawer` does exactly this
  (`paddingTop: 18 + insets.top`, `paddingBottom: 12 + insets.bottom`).
- **Android hardware back.** The current menu registers a `BackHandler` to pop
  the drill-down ([`components/menu/index.tsx:236-242`](../../components/menu/index.tsx)).
  That handler goes away with the drill-down; the **drawer needs its own**:
  while open, hardware back closes the drawer and returns `true`. Without this,
  back exits the screen with the drawer still mounted.
- **Do not verify iOS locally.** Per the standing note on this machine
  (Xcode version skew / disk), do not attempt a local iOS build to check this.
  Run `npx tsc --noEmit` and the jest suite, and let CI build.

### 2.3 `/menu` disappears — clean up every reference

Deleting `app/(main)/(drawer)/(tabs)/menu.tsx` removes the `/menu` route.
Known references:

| File | What it is | Action |
|---|---|---|
| `components/ui/menu-icon/index.tsx:13` | `<Link href="/menu">` hamburger | **Dead code today — nothing imports it.** Either delete the file, or repurpose it as the new drawer-opening icon (recommended — see §4.5). |
| `utils/observability/__tests__/analytics-context.test.ts:88` | Uses the string `"/menu"` as a sample screen name in an assertion | Harmless; it is a literal, not a route lookup. Leave it. |

Nothing in `DrawerMenuContentWeb.tsx` links to `/menu`, and
`DEFAULT_MEMBER_LANDING_PAGE` is `/content-strategies`
([`constants/App.ts:10`](../../constants/App.ts)), so no landing/redirect path
points at it.

### 2.4 Do **not** modify `shared-uis/components/CustomDrawer`

`CustomDrawerWrapper` and `OpenDrawerSubject`
([`shared-uis/components/CustomDrawer/index.tsx`](../../shared-uis/components/CustomDrawer/index.tsx))
live in the **`shared-uis` git submodule, shared with `trendly-users`**.

- It is hard-coded `left: 0` and slides from the left.
- On `!xl` it already hosts the **brand switcher**
  (`DrawerMenuContentMobile.tsx` — list of brands, Create New Brand, profile),
  opened by `OpenDrawerSubject.next(true)` from
  `DrawerToggleButton`, `DiscoverHeader`, `explore-influencers/header`, and the
  brand-title tap in `menu.tsx:62`.
- On `xl` it is the fixed sidebar column.

**The new Menu drawer is a second, independent, right-side drawer local to
`trendly-brands`.** Reusing `OpenDrawerSubject` would open both at once.
Building it locally also avoids a `shared-uis` PR + pointer bump + a
`trendly-users` regression surface (see the standing submodule-PR rule in the
root `CLAUDE.md`).

### 2.5 Styling rules that apply to all new code

From `trendly-brands/CLAUDE.md`:

- **No raw `fontSize`.** Wrap every one in `fs()`, every `lineHeight` in
  `lh()`, text-only fixed boxes in `fbox()` — from `@/constants/Typography`.
  ⚠️ `components/menu/index.tsx` currently has **14 raw `fontSize` values**
  (lines 641, 647, 686, 732, 738, 774, 780, 791, 820, 826, 833, 880, 888, 902).
  Since that file is being rewritten, **fix them as part of this change** —
  `fs()`/`lh()` are identity functions on desktop web, so wrapping cannot alter
  `xl` rendering.
- No hardcoded colours — `const colors = Colors(useTheme())`.
- Shadows, not borders, for separation. The drawer casts a **leftward** shadow
  (`shadowOffset: { width: -8, height: 0 }`).
- `StyleSheet.create` at the bottom of the file; no inline style objects in JSX.
- Call `useStyles(...)` directly — **never** `useMemo(() => useStyles(...))`.
- Must look right in both light and dark themes.

---

## 3. Current state (what the implementer will find)

### 3.1 Route tree (relevant slice)

```
app/(main)/(drawer)/
├── _layout.tsx                 # CustomDrawerWrapper(left drawer) + <Stack>
├── (tabs)/
│   ├── _layout.tsx             # the 5 tabs + 6 hidden screens
│   ├── inbox.tsx               # tab 4 today
│   ├── menu.tsx                # tab 5 today  ← DELETED by this change
│   └── (content)/
│       ├── content-strategies/index.tsx   # tab 1
│       ├── content-strategies/[strategyId].tsx (hidden, hides tab bar)
│       ├── content-calendar.tsx           # tab 2
│       ├── contents/index.tsx             # tab 3
│       └── contents/[contentId].tsx       (hidden)
└── (secondary)/
    ├── designs.tsx             # /designs   ← MOVES into (tabs)
    ├── designs/[designId].tsx  # /designs/:id ← MOVES into (tabs) (see §5.2)
    ├── (admin)/ (brand)/ (growth)/ (influencers)/ (modal)/
    ├── notifications.tsx  playground.tsx  settings.tsx
    └── (brand)/organizations/{index,[orgId]}.tsx   ← untouched
```

### 3.2 The tab bar — `app/(main)/(drawer)/(tabs)/_layout.tsx`

| Lines | Screen | Title |
|---|---|---|
| 83–96 | `(content)/content-strategies/index` | Strategy |
| 102–110 | `(content)/content-strategies/[strategyId]` | hidden; also hides the bar |
| 113–126 | `(content)/content-calendar` | Calendar |
| 129–142 | `(content)/contents/index` | Content |
| **144–163** | `inbox` | Inbox — has `tabBarBadge` from `useInboxUnread()` |
| **165–173** | `menu` | My Brand — icon is `<ProfileIcon />` (brand avatar) |
| 176–201 | five hidden screens | |

`menuTabButton` (line 41) and the `ProfileIcon` import (line 4) exist only for
the menu tab and become dead once it is gone.

### 3.3 The menu page — `app/(main)/(drawer)/(tabs)/menu.tsx` (129 lines)

A thin shell: `AppLayout` → `PageHeader` → `<Menu key={selectedBrand?.id} />`.
The header carries:

- **`customMainContent`** = brand name + chevron, tapping it calls
  `OpenDrawerSubject.next(true)` → opens the **left** brand-switcher drawer
  (lines 61–72). *This affordance has to survive somewhere — see §4.4.*
- **`actionButtons`** = a Copy-Brand-ID button (lines 81–91, handler 30–42).
- **`rightComponent`** = profile avatar → `/profile` (lines 44–59).

### 3.4 The menu body — `components/menu/index.tsx` (≈930 lines)

```
line 103   const [activeHub, setActiveHub] = useState<HubKey|null>(null)
line 119   const hubs = useMemo<Hub[]>(...)       ← the 4 hub definitions
line 236   BackHandler effect (Android back → setActiveHub(null))
line 252   const navigate = (href, locked) => { track(...); router.push(href) }
line 264   if (activeHub) { ...render the drilled-in category screen... }
line 326   // Hub home: brand card → quick chips → hub cards → org row
line 371-396  four <QuickChip>: AI Chat /playground · Design /designs ·
                                Messages /messages · Alerts /notifications
line 459   QuickChip, 482 HubCard, 521 ItemRow (sub-components)
line 617+  createStyles
```

**The four hubs** (line 119 onward), each gated per-item by
`canAccessNav(href, hasFeature, hasPrivilege)` from `@/constants/Access`, with
empty groups dropped and empty hubs hidden:

| Hub key | Title / subtitle | Groups → items |
|---|---|---|
| `manage` | **Manage Brand** · Profile, members, accounts | (untitled): Brand Profile, Design System, Connected Accounts, Members, Billing, **Settings (native only — `Platform.OS !== "web"`)** |
| `grow` | **Grow** · Organic, Paid, Performance | *Paid Growth*: Reporting & Analytics, Organic Conversions, Paid Mediums, Performance Marketing, Hire Us |
| `influencer` | **Influencer Led Campaigns** · Influencers, campaigns, analytics | *Discovery*: Discover Influencers, Collaboration Requests · *Execution*: Messages, Influencer Contracts · *Programs*: Affiliate Purchase, Partnership Ads |
| `admin` | **Admin Portal** · Operations, CMS, escalations | visible only when `manager?.isAdmin` · *Operations*: Invites Management, Brands CRM · *Content & Support*: Collaboration CMS, All Applications, Escalations |

Below the hub cards sits the **Organization row** (lines 419–450), which already
goes straight to `/organizations` or `/organizations/[orgId]` — **no change**.

### 3.5 Analytics already in place — keep it

- `track("menu_item_clicked", { item, surface: "menu_mobile", locked })`
  — fired for **every** row *including locked ones* (deliberate: a tap on a
  plan-gated row is the strongest upgrade-intent signal). Preserve this
  exactly, `locked` included, on the three new pages.
- `track("menu_hub_opened", { hub })` — fired when a hub card is tapped.
  Keep firing it at the point of navigation to the new page.

---

## 4. Target state

### 4.1 Tabs

```
Strategy  │  Calendar  │  Content  │  Design  │  Inbox
```

- `menu` `Tabs.Screen` deleted; `designs` `Tabs.Screen` added **between
  `contents/index` and `inbox`** (JSX order is tab order).
- Design tab icon: `faFilm` — the icon the menu chip and the web drawer already
  use for Design Studio (`components/menu/index.tsx:383`,
  `DrawerMenuContentWeb.tsx:112`). Title: **`Design`**.
- Inbox keeps its unread badge, just moves last.
- Delete `menuTabButton` (line 41) and the now-unused `ProfileIcon` import
  (line 4) from `(tabs)/_layout.tsx`. `components/explore-influencers/profile-icon.tsx`
  itself may become unused — check before deleting.

### 4.2 Menu drawer

New component, e.g. `components/menu/MenuDrawer.tsx`, plus a tiny provider
`contexts/menu-drawer-context.provider.tsx` exposing `{ open, openDrawer,
closeDrawer }`.

- **Mount once**, in
  [`app/(main)/(drawer)/_layout.tsx`](<../../app/(main)/(drawer)/_layout.tsx>)
  inside `CustomDrawerWrapper`, as a sibling *after* `<Stack />`. Mounting it
  there (rather than per-screen) means one instance, and it overlays the bottom
  tab bar instead of being clipped by it.
  Wrap the existing providers with `MenuDrawerProvider` next to
  `SidebarCollapsedProvider` / `InboxUnreadProvider` (lines 49–55).
- **Returns `null` when `xl`.**
- Slides in **from the right**; backdrop `Pressable` closes it; `zIndex` high
  enough to clear the tab bar (the left drawer uses `9999` — pick a value in the
  same band but do not fight it; they are never open together by design).
- Content = today's "Hub home" from `components/menu/index.tsx:326+`, minus the
  Design chip, plus the header affordances listed in §4.4.
- **Every navigation closes the drawer** before/with `router.push`.

### 4.3 Quick-action chips

`AI Chat` · `Messages` · `Alerts` — the **Design chip is removed**
(`components/menu/index.tsx:381-386`). With three chips at `flex: 1` the
"Design, not Design Studio" comment at lines 377–380 is obsolete; the remaining
labels have more room.

### 4.4 Affordances the old menu *page header* owned

The page is gone, so these have to live in the drawer header or they are lost:

| Affordance | Today | Put it |
|---|---|---|
| Brand name + chevron → opens the left **brand-switcher** drawer | `menu.tsx:61-72` | Drawer header title row. ⚠️ Opening the left drawer from inside the right drawer must **close the right one first** or they stack. |
| **Copy Brand ID** (+ `Toaster.success`) | `menu.tsx:30-42, 81-91` | Drawer header icon button. |
| Profile avatar → `/profile` | `menu.tsx:44-59` | Drawer header right, or the drawer footer. |

### 4.5 Header menu icon on all five tabs

Each of the five tab screens renders `PageHeader`
([`components/ui/page-header/index.tsx`](../../components/ui/page-header/index.tsx)).
Add the hamburger as the **last** right-hand element on each.

| Screen | Current header props | How to add the icon |
|---|---|---|
| `(content)/content-strategies/index.tsx:115-121` | `rightComponent={headerLeftAction}` (a `faBars` that opens `StrategiesDrawer`, and is `null` when there are no strategies) | ⚠️ **Collision: two hamburgers.** `rightComponent` is a single node — wrap both in a fragment/`View`, and make sure the two `faBars` icons are visually distinguishable, or give the strategies one a different icon. |
| `(content)/content-calendar.tsx:412-418` | `actionButtons={headerActionButtons}` | Append to `actionButtons`. |
| `(content)/contents/index.tsx:150-157` | `viewingActionButtons` + `workflowActionButtons` | Append to `viewingActionButtons` (it is the navigation-oriented group). |
| `designs.tsx:177-183` (after the move) | `actionButtons={actionButtons}`, `showBackButton={!xl}` | Append to `actionButtons`; **change `showBackButton` to `false`** — a tab root has nothing to go back to. |
| `inbox.tsx:15-23` | `actionButtons={[<InboxModeToggle/>]}` | Append to `actionButtons`. |

Notes:
- All five already pass `mobileActions="all"`, so right-hand content *is* shown
  on mobile — no `PageHeader` change needed for that.
- The icon component must **render `null` on `xl`** (on desktop the sidebar is
  always there). Cleanest: one shared `<MenuDrawerButton />` that self-guards,
  so each screen just appends it unconditionally.
- `components/ui/menu-icon/index.tsx` is the obvious thing to repurpose: same
  `faNavicon` icon, swap the `<Link href="/menu">` for `openDrawer()` and add
  the `xl` guard. It is currently imported by nothing, so this is free.

### 4.6 The three new `(menu)` pages

Create the route group **`app/(main)/(drawer)/(secondary)/(menu)/`**:

```
(secondary)/(menu)/
├── manage-brand.tsx            → /manage-brand
├── grow.tsx                    → /grow
└── influencer-campaigns.tsx    → /influencer-campaigns
```

Parentheses are organisational only — the URLs carry no `(menu)` segment, which
matches how `(admin)`, `(brand)`, `(growth)`, `(influencers)` already work in
this repo. **No `_layout.tsx` is needed** — the parent `(drawer)/_layout.tsx`
`<Stack screenOptions={{ headerShown: false }} />` already hosts them, exactly
as it hosts every other `(secondary)` screen. (Only `(modal)` and `(collab)`
add their own layout, because they need `presentation: "formSheet"`.)

Each page:

- `AppLayout` + `PageHeader` with the hub's `title` / `subtitle` and the default
  back button (`showBackButton` unset → true on `!xl`), replacing the custom
  "← Brand Menu" back row at `components/menu/index.tsx:272-287`.
- Renders the hub's groups/items using the existing `ItemRow` (line 521) and the
  group/section styling from the drill-down branch (lines 288–310).
- Fires the same `track("menu_item_clicked", …)` with `surface: "menu_mobile"`.
- Tapping a hub card in the drawer → `closeDrawer()` → `router.push("/grow")`
  etc., after firing `track("menu_hub_opened", { hub })`.

**Extract the hub definitions.** `hubs` (`components/menu/index.tsx:119-233`)
is consumed by both the drawer (cards) and the three pages (items), and it calls
hooks (`useBrandContext`, `useAuthContext`). Pull it into
`components/menu/use-menu-hubs.ts` returning the gated `Hub[]`, and have all
four call sites read from it. One definition, one `canAccessNav` gate.

**Gating still applies per page.** A hub hidden by `canAccessNav` has no card in
the drawer, but its URL is still typeable. Each page should handle "this hub
resolved to zero visible groups" — render an empty/denied state or
`router.replace` away, rather than an empty scroll view.

### 4.7 Admin Portal — open decision

The user named **three** hubs. There are **four**: `admin` ("Admin Portal",
visible only when `manager?.isAdmin`) also drills down today.

Recommendation: **give it a fourth page**, `(menu)/admin-portal.tsx`. Otherwise
the entire `activeHub` drill-down machinery (state, `BackHandler`, the
`if (activeHub)` branch, its styles) has to stay alive inside the drawer purely
for admins — which is most of what this change is removing. Flag it and
confirm before building; it is cheap either way.

---

## 5. Implementation order

Suggested phases — each is independently compilable and reviewable.

### Phase 0 — branch

Per the root `CLAUDE.md` standing rule: `git checkout dev`, pull, then branch.
Because other sessions share this checkout, prefer a worktree:

```bash
git -C /Users/rsinha/Trendly/trendly-brands worktree add ../.worktrees/mobile-menu-drawer -b feature/mobile-menu-drawer origin/dev
```

PR targets **`dev`**, never `master`. No submodule changes are expected; if that
turns out false, the submodule gets its own PR to its own `dev` **first**.

### Phase 1 — extract the hubs

`components/menu/use-menu-hubs.ts`: move `HubKey` / `Item` / `ItemGroup` / `Hub`
types and the `hubs` `useMemo` out of `components/menu/index.tsx` verbatim,
including the `canAccessNav` gate and the `Platform.OS !== "web"` Settings item.
Point the existing menu at it. **No behaviour change — merge-safe on its own.**

### Phase 2 — the three (four) `(menu)` pages

Build them against `use-menu-hubs`, reusing `ItemRow`. Verify each new URL
renders standalone before anything else moves.

### Phase 3 — Design becomes a tab

1. `git mv` `(secondary)/designs.tsx` → `(tabs)/designs.tsx`.
2. `git mv` `(secondary)/designs/` → `(tabs)/designs/` (see §5.2 below).
3. Register both in `(tabs)/_layout.tsx`: `designs` as tab 4 (`faFilm`,
   title `Design`), `designs/[designId]` hidden **and** hiding the tab bar —
   copy the `[strategyId]` pattern at lines 102–110, since the studio is a
   full-screen surface with its own bottom-anchored UI:
   ```tsx
   <Tabs.Screen
       name="designs/[designId]"
       options={{
           tabBarItemStyle: { display: "none" },
           tabBarStyle: { display: "none" },
           headerShown: false,
       }}
       getId={({ params }) => params?.designId as string}
   />
   ```
4. `designs.tsx`: `showBackButton={false}`.
5. Move `inbox` after it.

### Phase 4 — the drawer

Provider + `MenuDrawer` + mount in `(drawer)/_layout.tsx`. Port the hub-home
body, drop the Design chip, move the three header affordances in, wire
`BackHandler`, wrap every `fontSize` in `fs()`.

### Phase 5 — header buttons + teardown

`MenuDrawerButton` on all five tab screens; delete
`app/(main)/(drawer)/(tabs)/menu.tsx`; strip the now-dead drill-down code,
`menuTabButton`, and the `ProfileIcon` import.

### 5.2 ⚠️ The `/designs` route-tree split

`designs.tsx` (`/designs`) and `designs/[designId].tsx` (`/designs/:id`) are a
single URL subtree. Moving only the index into `(tabs)` leaves the detail route
in a different navigator (`(secondary)`'s stack) under the same path prefix.
That is how you get "back from the studio lands nowhere" on web and a stale tab
bar on native.

**Move both.** `designs/[designId].tsx` imports everything via the `@/` alias,
so no import paths change. If the mover decides to keep the detail in
`(secondary)` instead, that is a deliberate call that must be tested explicitly:
deep-link `/designs/<id>`, then back, on web **and** native.

---

## 6. Verification

Run from `trendly-brands/`:

```bash
npx tsc --noEmit
```

```bash
npm test
```

> Run the **full** jest suite, not a subset — a subset run has let a regression
> through in this repo before. `constants/__tests__/Typography.test.ts` locks
> the web-identity contract of `fs`/`lh`; it must stay green.

Then, on the **web dev server at a phone-width viewport** and at `xl`:

| # | Check | Expect |
|---|---|---|
| 1 | `!xl` tab bar | Strategy · Calendar · Content · Design · Inbox, in that order; Inbox badge still appears |
| 2 | `!xl`, each of the five tabs | hamburger at the far right of the header; tapping it slides the menu in from the right |
| 3 | Drawer | backdrop tap closes; Android hardware back closes (and does not exit the screen); every row closes it before navigating |
| 4 | Drawer quick chips | AI Chat · Messages · Alerts — **no Design chip** |
| 5 | Drawer hub cards | Manage Brand → `/manage-brand`, Grow → `/grow`, Influencer Led Campaigns → `/influencer-campaigns`; each is a real page with a working back button; no in-place drill-down anywhere |
| 6 | Organization row | unchanged — `/organizations` or `/organizations/[orgId]` |
| 7 | Brand-switcher | the left drawer still opens from the drawer's brand-name row, and from Discover / Explore headers; the two drawers are never open together |
| 8 | Copy Brand ID | still present, still toasts |
| 9 | `/designs` and `/designs/<id>` | index shows the tab bar and no back button; the studio hides the tab bar; back works on web and native |
| 10 | **`xl`** | sidebar, sub-drawers, hover-float and page layout **identical to `dev`**; no hamburger in any header; no right drawer reachable |
| 11 | Both themes | light and dark correct on every new surface |
| 12 | Gated member (non-admin, limited features) | hubs/rows hidden as before; a hidden hub's URL does not render an empty page |

---

## 7. Files touched (expected)

**Modified**
- `app/(main)/(drawer)/_layout.tsx` — mount provider + drawer
- `app/(main)/(drawer)/(tabs)/_layout.tsx` — tab set & order
- `app/(main)/(drawer)/(tabs)/(content)/content-strategies/index.tsx` — header button
- `app/(main)/(drawer)/(tabs)/(content)/content-calendar.tsx` — header button
- `app/(main)/(drawer)/(tabs)/(content)/contents/index.tsx` — header button
- `app/(main)/(drawer)/(tabs)/inbox.tsx` — header button
- `components/menu/index.tsx` — becomes the drawer body (or is replaced by `MenuDrawer.tsx`)
- `components/ui/menu-icon/index.tsx` — repurposed as `MenuDrawerButton`

**Added**
- `contexts/menu-drawer-context.provider.tsx`
- `components/menu/MenuDrawer.tsx`
- `components/menu/use-menu-hubs.ts`
- `app/(main)/(drawer)/(secondary)/(menu)/manage-brand.tsx`
- `app/(main)/(drawer)/(secondary)/(menu)/grow.tsx`
- `app/(main)/(drawer)/(secondary)/(menu)/influencer-campaigns.tsx`
- `app/(main)/(drawer)/(secondary)/(menu)/admin-portal.tsx` *(pending §4.7)*

**Moved**
- `app/(main)/(drawer)/(secondary)/designs.tsx` → `app/(main)/(drawer)/(tabs)/designs.tsx`
- `app/(main)/(drawer)/(secondary)/designs/[designId].tsx` → `app/(main)/(drawer)/(tabs)/designs/[designId].tsx`

**Deleted**
- `app/(main)/(drawer)/(tabs)/menu.tsx`

**Must NOT be touched**
- `shared-uis/`, `shared-libs/`, `shared-constants/` (submodules)
- `components/drawer-layout/DrawerMenuContentWeb.tsx`
- `components/drawer-layout/sidebar-collapsed-context.tsx`
- `components/drawer-layout/DrawerMenuContentMobile.tsx` (the brand switcher)
- anything under `app/(main)/(drawer)/(secondary)/(brand)/organizations/`

---

## 8. Decisions taken

The four questions this spec left open, and how they were settled when it was
built.

### 8.1 Admin Portal — a fourth page

`(menu)/admin-portal.tsx`, like the other three. Keeping it as a drill-down
would have meant the `activeHub` state, the `BackHandler`, the `if (activeHub)`
branch and its styles all surviving inside the drawer *for admins only* — which
is most of what this change exists to remove. It is visible only when
`manager?.isAdmin`, exactly as the card always was.

### 8.2 Two hamburgers on Strategy — different glyphs, opposite roles

Both buttons stay where they are, because moving the strategies switcher across
the header would be a visible change to the `xl` layout, which this change is
not allowed to make.

Instead:

- the **strategies switcher** becomes `faBarsStaggered` — FontAwesome's "a
  list of things" to `faBars`'s "a menu";
- the **menu button** is `faBars` inside a tinted circular chip
  (`colors.tag`, 36×36), matching the Copy-Brand-ID chip this app already uses.

On `xl` the menu button is `null`, so the only `xl`-visible difference on that
screen is which of two near-identical glyphs is drawn in the same 18pt slot.

### 8.3 Brand switcher — still the left drawer

The right drawer's brand-name row calls `closeDrawer()` and then, after the
closing slide finishes, `OpenDrawerSubject.next(true)`. Folding brand switching
into the right drawer would have meant either duplicating
`DrawerMenuContentMobile` or editing the `shared-uis` submodule, and the left
drawer is also opened from Discover and Explore, so it has to keep working
regardless.

### 8.4 Design tab — lands on `/designs`

The index, not the studio. A tab is a place you return to; opening the studio
directly would mean the tab's destination depends on which design you last
touched, and there would be no way back to the shelf from the bar.

---

## 9. What shipped that this spec did not call for

- **`components/menu/menu-hubs.ts`** — the hub definitions and the access gate
  as a pure module (no React, no contexts), so the gating has tests:
  `components/menu/__tests__/menu-hubs.test.ts`, 12 cases. `use-menu-hubs.ts`
  is now just the hook that feeds it contexts. This follows the repo's existing
  pure-logic-module convention.
- **The old menu's 14 raw `fontSize` values are gone** — everything new is
  `fs()` / `lh()`.
- **`components/ui/menu-icon/` deleted** rather than repurposed; the button
  lives beside the drawer it opens, at `components/menu/MenuDrawerButton.tsx`.
- **`MenuDrawerButton` also hides itself inside the Trendly Studio shell**, not
  only on `xl`: the host draws the navigation there at any width, and the
  drawer is never mounted, so the button would have been dead.
- **The drawer is mounted as a sibling of `CustomDrawerWrapper`**, not inside
  its children, so its stacking against the brand-switcher drawer is two
  explicit `zIndex` values (9998 vs 9999) rather than an assumption about
  nesting.

### Known, pre-existing, not touched

- `node_modules` is committed to `dev` as a **symlink** (`→ ../../node_modules`,
  mode 120000), added in `bdcdaf5` (#616). `.gitignore` has `node_modules/`
  with a trailing slash, which does not match a symlink. Worth removing in its
  own change.
- Three jest suites cannot run on any branch — `components/__tests__/StyledText-test.js`
  needs `react-test-renderer` and the two `shared-libs/firestore/crowdy-chat/tests/*`
  need `@firebase/rules-unit-testing`; neither package is in `package.json`.
