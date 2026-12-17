// Metro, with one job beyond the Expo default: keep `studio/` out of the
// React Native bundle entirely.
//
// `studio/` is the web Design Studio — a separate Vite + DOM React app with
// its own node_modules, including its own copy of React. Expo ships no Metro
// config by default, so Metro would crawl the whole project root, find that
// second React and resolve files out of a tree that is not part of this app.
// Blocking it is what keeps adding the SPA from changing anything about the
// native or Expo-web build.
const path = require("path");

const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

const studioDir = path.resolve(__dirname, "studio");
const escaped = studioDir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Metro tests blockList against absolute paths, so anchoring to the resolved
// directory avoids catching anything else that happens to be named "studio".
const studioBlock = new RegExp(`^${escaped}${path.sep === "\\" ? "\\\\" : "/"}.*`);

// APPEND. Expo's default blockList is an array — `.expo/types` and
// `**/__tests__/**` — and assigning over it silently drops both.
const existing = config.resolver.blockList;
config.resolver.blockList = Array.isArray(existing)
    ? [...existing, studioBlock]
    : existing
      ? [existing, studioBlock]
      : [studioBlock];

module.exports = config;
