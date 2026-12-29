import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end smoke tests against the production build (`vite preview`).
 *
 * Set PW_CHROMIUM_PATH to use an already-installed Chromium instead of the
 * one `npx playwright install chromium` downloads (CI uses the download).
 */
const executablePath = process.env.PW_CHROMIUM_PATH;
const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: "tests/e2e",
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? "github" : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "off",
  },
  webServer: {
    command: "npm run preview -- --port 4173 --strictPort",
    url: "http://localhost:4173",
    reuseExistingServer: !isCI,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: executablePath ? { executablePath } : {},
      },
    },
  ],
});
