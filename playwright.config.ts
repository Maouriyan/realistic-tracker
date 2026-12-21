import { existsSync } from "node:fs";
import { defineConfig, devices } from "@playwright/test";

// Dev-server specs run against `vite` on 5179. The two build-target specs run against the
// production builds in dist/ (file:// for the single file, `vite preview` on 4179 for /app/).
// Those need `npm run build` first, so they are only registered when the built output exists:
// on a fresh clone `npx playwright test` still runs everything that does not need a build.
const BUILT = /(targets|no-network)\.spec\.ts$/;
const hasBuild = existsSync("dist/app/index.html") && existsSync("dist/realistic-tracker.html");

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  reporter: "list",
  projects: [
    { name: "chromium", testIgnore: BUILT, use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5179" } },
    ...(hasBuild ? [{ name: "targets", testMatch: BUILT, use: { ...devices["Desktop Chrome"] } }] : []),
  ],
  webServer: [
    {
      command: "npx vite --port 5179 --strictPort",
      url: "http://localhost:5179",
      reuseExistingServer: !process.env.CI,
    },
    ...(hasBuild
      ? [
          {
            command: "npx vite preview --mode hosted --port 4179 --strictPort",
            url: "http://localhost:4179/app/",
            reuseExistingServer: !process.env.CI,
          },
        ]
      : []),
  ],
});
