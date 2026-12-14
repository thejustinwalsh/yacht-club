import { builtinModules } from "node:module";
import { defineConfig } from "vite";

// Separate server-only bundle: no UI modules or browser polyfills in the worker.
export default defineConfig({
  // This server-only bundle does not serve browser assets; avoid copying all of public.
  publicDir: false,
  build: {
    target: "node24",
    outDir: "dist/worker",
    emptyOutDir: true,
    lib: {
      entry: "packages/server/production-workflows.ts",
      formats: ["es"],
      fileName: () => "worker.js",
    },
    rolldownOptions: {
      external: (id) => id.startsWith("node:") || builtinModules.includes(id),
      output: {
        // Bundled CommonJS dependencies (web-push) still require Node builtins.
        // Supply native require inside the ESM bundle, without browser shims.
        banner:
          'import { createRequire as createNodeRequire } from "node:module"; const require = createNodeRequire(import.meta.url);',
      },
    },
  },
});
