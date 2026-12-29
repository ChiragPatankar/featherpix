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
  test: {
    include: ["tests/unit/**/*.test.ts"],
    environment: "node",
  },
});
