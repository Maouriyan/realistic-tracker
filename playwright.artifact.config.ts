import { defineConfig, devices } from "@playwright/test";

// The Claude artifact build (npm run build:artifact) served from dist-artifact/, with a stand-in
// for Claude's runtime (window.claude) injected by the spec. Run with npm run test:artifact.
export default defineConfig({
  testDir: "tests/artifact",
  fullyParallel: true,
  reporter: "list",
  projects: [{ name: "artifact", use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:4180" } }],
  webServer: {
    command: "npx vite preview --mode artifact --port 4180 --strictPort",
    url: "http://localhost:4180/",
    reuseExistingServer: !process.env.CI,
  },
});
