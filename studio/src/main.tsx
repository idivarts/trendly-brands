import { StudioApp } from "@hyperframes/studio";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// The precompiled stylesheet, deliberately. `@hyperframes/studio/theme.css`
// and `components.css` are Tailwind 4 sources and would drag a Tailwind
// toolchain into a repo that has none (Concern 4). `dist/styles.css` is the
// built output of exactly those files, so it needs no build step of ours.
import "@hyperframes/studio/styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("index.html must provide #root");

createRoot(root).render(
    <StrictMode>
        <StudioApp />
    </StrictMode>,
);
