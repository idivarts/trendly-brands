import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * Trendly Studio — the web Design Studio.
 *
 * The editor itself is `@hyperframes/studio`, mounted whole. Everything this
 * config does is point it at a studio-server: `StudioApp` talks to its own
 * origin under `/api`, so a dev server needs that path proxied somewhere real.
 *
 * In Phase 1 that somewhere is a local `npx hyperframes preview` server, which
 * is the same `createStudioApi` surface Phase 2 will implement against the Go
 * API. Set STUDIO_API_ORIGIN to point at either one.
 */
const apiOrigin = process.env.STUDIO_API_ORIGIN ?? "http://localhost:7781";

export default defineConfig({
    plugins: [react()],
    server: {
        port: 7790,
        // `/api` and the sealed-preview routes both live on the studio-server.
        //
        // The studio-server guards writes two ways: an allow-list on the Host
        // header, and a cross-site check that compares Origin/Referer against
        // that host. A write from this dev server is refused by default —
        // every GET succeeds, the PUT comes back 403 (Concern 12).
        //
        // `changeOrigin: false` keeps the Host header as this dev server's own
        // origin, so Host and Origin agree and the request reads as same-site.
        // Telling the studio-server to allow that host is then the documented
        // way in — start it with:
        //
        //     HYPERFRAMES_PREVIEW_ALLOWED_HOSTS=localhost:7790 npx hyperframes preview <dir>
        //
        // Do NOT instead rewrite the Origin header here. That satisfies the
        // check for *any* caller, so any page open in the developer's browser
        // could write to their project through this proxy. The allow-list
        // keeps the cross-site check doing its job.
        proxy: {
            "/api": {
                target: apiOrigin,
                changeOrigin: false,
                ws: true,
            },
        },
    },
    build: {
        outDir: "dist",
        sourcemap: true,
    },
});
