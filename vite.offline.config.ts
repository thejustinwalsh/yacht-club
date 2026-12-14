import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import stylex from "@stylexjs/unplugin";

// A public client shell, independent of RSC/API responses and server routing.
export default defineConfig({
  publicDir: false,
  plugins: [
    stylex.vite(),
    react({ babel: { plugins: [["babel-plugin-react-compiler", { target: "19" }]] } }),
  ],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "public/offline-runtime",
    emptyOutDir: true,
    lib: {
      entry: "app/offline-entry.tsx",
      formats: ["es"],
      fileName: () => "offline-app.js",
      cssFileName: "offline-app",
    },
    minify: true,
  },
});
