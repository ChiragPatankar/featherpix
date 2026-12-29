import { VitePWA } from "vite-plugin-pwa";
import { featherpixHeaders } from "./build/headers.ts";
import { featherpixSeo } from "./build/seo.ts";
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
    // Landing pages (/png-to-webp …), meta tags, sitemap.xml and robots.txt.
    featherpixSeo(),
    // Security + caching headers: dist/_headers for Cloudflare, and `vite preview`.
    featherpixHeaders(),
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
        // Only social-media crawlers fetch the preview image; don't make
        // every visitor download it for offline use.
        globIgnores: ["og-image.png"],
        // Landing pages are emitted as e.g. png-to-webp.html but served at
        // /png-to-webp. Workbox's precache route has `cleanURLs` on by
        // default, so /png-to-webp is answered from png-to-webp.html offline.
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
