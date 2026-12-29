// ESLint "flat config". Type-aware rules use the TypeScript compiler to catch
// bugs plain syntax rules can't (e.g. un-awaited promises, unsafe `any`).
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  { ignores: ["dist/", "coverage/", "src/wasm/", "playwright-report/", "test-results/"] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: { allowDefaultProject: ["eslint.config.js"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  // Plain JS files (just this config) aren't type-checked.
  { files: ["**/*.js"], extends: [tseslint.configs.disableTypeChecked] },
  prettier, // must be last: turns off rules that conflict with Prettier
);
