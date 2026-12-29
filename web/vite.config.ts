import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

// Vite serves and bundles the frontend; Vitest reads the `test` block below.
export default defineConfig({
  build: {
    target: "es2022",
  },
  worker: {
    // Emit workers as ES modules so they can `import` the wasm-bindgen glue.
    format: "es",
  },
  plugins: [
    /**
     * Makes Featherpix an installable, offline-capable PWA.
     *
     * Workbox generates a service worker that *precaches* every build output,
     * including the WASM engine, so after the first visit the whole app works
     * without a network connection. Web Workers inherit their page's service
     * worker, so the WASM fetch inside the compression worker is served from
     * the cache too.
     */
    VitePWA({
      registerType: "autoUpdate", // new versions activate on the next load
      includeAssets: ["favicon.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "Featherpix",
        short_name: "Featherpix",
        description:
          "Private image compression powered by Rust. Compress, resize and convert images in your browser.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#f5f8fa",
        theme_color: "#f5f8fa",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{html,js,css,svg,png,wasm,webmanifest}"],
        // The engine is ~900 KB uncompressed; Workbox skips files over 2 MB by default.
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: "/index.html",
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
