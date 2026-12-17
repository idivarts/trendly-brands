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
        // Proxying rather than running cross-origin keeps us clear of the
        // `allowedHosts` write restriction described in Concern 12.
        proxy: {
            "/api": {
                target: apiOrigin,
                changeOrigin: true,
                ws: true,
                // `createStudioApi` rejects any write whose Origin is not its
                // own: a PUT from this dev server comes back 403 while every
                // GET succeeds (Concern 12, confirmed by probe in Phase 1).
                // Rewriting Origin on the way out is the dev answer. In
                // production the SPA is served from the same origin as the
                // API, so nothing here applies.
                headers: { Origin: apiOrigin },
            },
        },
    },
    build: {
        outDir: "dist",
        sourcemap: true,
    },
});
