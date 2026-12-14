import { resolve } from "node:path";
import { copyWorkboxLibraries, injectManifest } from "workbox-build";

const root = resolve(import.meta.dirname, "..");
const publicDirectory = resolve(root, "public");
// Generate before vinext builds: its compiled public-file allowlist must include
// the worker/runtime. Copying them into dist afterwards produces production 404s.
await copyWorkboxLibraries(publicDirectory);
const result = await injectManifest({
  swSrc: resolve(root, "scripts/pwa-service-worker.mjs"),
  swDest: resolve(publicDirectory, "sw.js"),
  globDirectory: publicDirectory,
  globPatterns: [
    "manifest.webmanifest",
    "offline.html",
    "offline-runtime/*.{js,css}",
    "favicon.svg",
    "icons/**/*.{png,svg}",
    "fonts/**/*.{woff2,txt}",
  ],
  maximumFileSizeToCacheInBytes: 2 * 1024 * 1024,
});
if (result.warnings.length) throw new Error(result.warnings.join("\n"));
console.log(`Generated PWA worker with ${result.count} public assets before vinext build.`);
