import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin, type UserConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { viteSingleFile } from "vite-plugin-singlefile";

const { version } = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "package.json"), "utf8")) as { version: string };

// The release targets are selected with `--mode`: `vite build --mode hosted | single | artifact`.
// Any other mode (dev server, Vitest) is "dev": no CSP tag, no service worker.
// "artifact" is the Claude artifact build (src/artifact/): one ES module app.js plus app.css in
// dist-artifact/, loaded by the small pages scripts/artifact-pages.mjs writes. Claude's own
// content policy applies there, so it has no CSP tag, no service worker and no HTML of its own.
type Target = "hosted" | "single" | "artifact" | "dev";

// --primary (oklch(0.52 0.095 215)) as hex, for the manifest and theme-color. Same value scripts/make-icons.mjs paints.
const PRIMARY = "#00768b";

// Content-Security-Policy per target, delivered as a <meta> tag. dist/_headers (scripts/assemble-dist.mjs) reads
// the tag back out of the built HTML and sends the identical policy as a header, so the two cannot drift.
// Inline styles are needed by Radix/Recharts positioning; the single file also inlines its scripts.
const CSP: Record<Exclude<Target, "dev" | "artifact">, string> = {
  hosted: [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
    "font-src 'self' data:", "connect-src 'self'", "worker-src 'self' blob:", "manifest-src 'self'",
    "object-src 'none'", "base-uri 'self'", "form-action 'none'",
  ].join("; "),
  single: [
    "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'", "img-src data: blob:",
    "font-src data:", "connect-src 'none'", "worker-src blob:", "form-action 'none'", "base-uri 'none'",
  ].join("; "),
};

function targetHtml(target: Target): Plugin {
  return {
    name: "realistic-tracker:target-html",
    transformIndexHtml: {
      order: "pre",
      // Plain string injection: Vite's tag serializer would HTML-escape the quotes inside the CSP value.
      handler(html) {
        if (target === "dev" || target === "artifact") return html;
        const tags = [
          `<meta http-equiv="Content-Security-Policy" content="${CSP[target]}" />`,
          `<meta name="theme-color" content="${PRIMARY}" />`,
          // The single file has no files beside it, and its CSP allows only data:/blob: images, so no icon links there.
          ...(target === "hosted"
            ? [
                `<link rel="icon" type="image/svg+xml" href="/app/icons/icon.svg" />`,
                `<link rel="apple-touch-icon" href="/app/icons/maskable-512.png" />`,
              ]
            : []),
        ];
        return html.replace("<head>", `<head>\n    ${tags.join("\n    ")}`);
      },
    },
  };
}

// Where the site is served from. "/" for Cloudflare Pages; "/realistic-tracker/" for GitHub Pages.
const SITE_BASE = process.env.SITE_BASE ?? "/";
if (!SITE_BASE.startsWith("/") || !SITE_BASE.endsWith("/")) throw new Error(`SITE_BASE must start and end with "/" (got ${SITE_BASE}).`);
const APP_BASE = `${SITE_BASE}app/`;
// The hosted app's full address, which the single file suggests when its browser refuses storage.
const HOSTED_URL = process.env.SITE_URL ? `${process.env.SITE_URL.replace(/\/$/, "")}/app/` : "https://realistic-tracker.pages.dev/app/";

export default defineConfig(({ mode }) => {
  const target: Target = mode === "hosted" || mode === "single" || mode === "artifact" ? mode : "dev";
  const define = {
    __APP_VERSION__: JSON.stringify(version),
    __HOSTED_URL__: JSON.stringify(HOSTED_URL),
    "import.meta.env.VITE_TARGET": JSON.stringify(target),
  };
  if (target === "artifact") {
    return {
      base: "./",
      publicDir: false,
      plugins: [react(), tailwindcss()],
      define,
      resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
      build: {
        outDir: "dist-artifact",
        emptyOutDir: true,
        // Fonts and images go inside app.css / app.js: the page may load only its own files.
        assetsInlineLimit: 100_000_000,
        cssCodeSplit: false,
        modulePreload: false,
        chunkSizeWarningLimit: 4000,
        rolldownOptions: {
          input: path.resolve(import.meta.dirname, "src/artifact/main.tsx"),
          // One module: parts loaded on demand elsewhere (backup, imports) are inlined here.
          output: { format: "es", entryFileNames: "app.js", assetFileNames: "app[extname]", codeSplitting: false },
        },
      },
    } satisfies UserConfig;
  }
  return {
    base: target === "hosted" ? APP_BASE : target === "single" ? "./" : "/",
    publicDir: target === "single" ? false : "public",
    plugins: [
      react(),
      tailwindcss(),
      targetHtml(target),
      ...(target === "hosted"
        ? [
            VitePWA({
              registerType: "autoUpdate",
              injectRegister: false, // main.tsx registers, behind its feature checks
              includeAssets: ["icons/icon.svg"],
              workbox: { globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"], cleanupOutdatedCaches: true },
              manifest: {
                name: "Realistic Tracker",
                short_name: "Tracker",
                description: "Track your hours, habits, mood and money. Nothing leaves your device.",
                start_url: APP_BASE,
                scope: APP_BASE,
                display: "standalone",
                theme_color: PRIMARY,
                background_color: "#f8fafb",
                icons: [
                  { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
                  { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
                  { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
                ],
              },
            }),
          ]
        : []),
      ...(target === "single" ? [viteSingleFile({ outputFileName: "realistic-tracker.html" })] : []),
    ],
    define,
    resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
    build: {
      // hosted -> dist/app/ ; single -> dist/realistic-tracker.html (beside it, so it must not empty dist/)
      outDir: target === "hosted" ? "dist/app" : "dist",
      emptyOutDir: target === "hosted",
    },
  };
});
