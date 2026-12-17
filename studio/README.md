# Trendly Studio

The **web** Design Studio. The editor is `@hyperframes/studio`, mounted whole —
this package is the shell around it, not a reimplementation of it.

Native mobile keeps the v3 studio in `components/designs/`. This does not
replace it; see the plan doc for why there are three clients.

## Running it

```bash
npm install
npm run dev
```

`StudioApp` talks to a studio-server on its own origin under `/api`. The dev
server proxies that to `STUDIO_API_ORIGIN`, which defaults to
`http://localhost:7781` — a local `npx hyperframes preview <project>`. Phase 2
replaces that with Trendly's own `createStudioApi` adapter, which reads through
the Go API only.

## Rules that apply here

- **Nothing upstream is forked or vendored, and versions are pinned exactly.**
  Upstream ships ~34 commits a day; upgrades are deliberate, never a caret.
- **Prefer an upstream component.** Where Trendly needs something upstream has
  no component for — brand kit, brand voice, per-platform variations, "schedule
  this post", token gating — build it from `@hyperframes/studio/ui` primitives
  and their theme tokens, and say in the PR what was looked at first.
- The `fs()` / `lh()` typography rule in the repo root `CLAUDE.md` is a React
  Native rule. It does **not** apply in here: this is a DOM app and type scales
  through their theme.

## Attribution

Built on [HyperFrames](https://github.com/heygen-com/hyperframes) by HeyGen,
licensed under Apache-2.0. See `NOTICE`. HyperFrames and HeyGen are not
affiliated with Trendly and do not endorse it.
