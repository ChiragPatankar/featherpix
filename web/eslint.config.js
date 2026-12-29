// ESLint "flat config". Type-aware rules use the TypeScript compiler to catch
// bugs plain syntax rules can't (e.g. un-awaited promises, unsafe `any`).
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: [
      "dist/",
      "dev-dist/",
      "coverage/",
      "src/wasm/",
      "playwright-report/",
      "test-results/",
      "bench-images/",
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.js", "scripts/*.mjs"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // Plain JS files (this config, build scripts) aren't type-checked.
  {
    files: ["**/*.js", "**/*.mjs"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: { globals: { ...globals.node } },
  },
  prettier, // must be last: turns off rules that conflict with Prettier
);
