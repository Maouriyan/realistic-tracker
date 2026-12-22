import { defineConfig, devices } from "@playwright/test";

// Takes the README screenshots into docs/screenshots/ (`npm run screenshots`). Not part of the test run.
export default defineConfig({
  testDir: "tests/screenshots",
  reporter: "list",
  timeout: 120_000,
  projects: [
    {
      name: "screenshots",
      use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5179", locale: "en-US", timezoneId: "America/New_York" },
    },
  ],
  webServer: { command: "npx vite --port 5179 --strictPort", url: "http://localhost:5179", reuseExistingServer: true },
});
