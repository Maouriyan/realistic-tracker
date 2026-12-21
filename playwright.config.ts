import { defineConfig, devices } from "@playwright/test";

// Dev-server specs run against `vite` on 5179. The two build-target specs run against the
// production builds in dist/ (file:// for the single file, `vite preview` on 4179 for /app/).
const BUILT = /(targets|no-network)\.spec\.ts$/;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  reporter: "list",
  projects: [
    { name: "chromium", testIgnore: BUILT, use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5179" } },
    { name: "targets", testMatch: BUILT, use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: "npx vite --port 5179 --strictPort",
      url: "http://localhost:5179",
      reuseExistingServer: !process.env.CI,
    },
    {
      command: "npx vite preview --mode hosted --port 4179 --strictPort",
      url: "http://localhost:4179/app/",
      reuseExistingServer: !process.env.CI,
    },
  ],
});
