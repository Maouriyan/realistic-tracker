// Final build step: puts the landing page at dist/index.html and writes dist/_headers for Cloudflare Pages.
// Each CSP header is read back out of the built page's own <meta> tag, so header and tag are always identical.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

function metaCsp(file) {
  if (!existsSync(file)) throw new Error(`${file} is missing. Run build:hosted and build:single first.`);
  const m = /<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content="([^"]+)"/.exec(readFileSync(file, "utf8"));
  if (!m) throw new Error(`${file} has no Content-Security-Policy meta tag.`);
  return m[1];
}

copyFileSync(root("site/index.html"), root("dist/index.html"));

const landing = metaCsp(root("dist/index.html"));
const app = metaCsp(root("dist/app/index.html"));
const single = metaCsp(root("dist/realistic-tracker.html"));

// frame-ancestors only works in a header, not in a meta tag. Nothing here is meant to be embedded.
const common = [
  "X-Content-Type-Options: nosniff",
  "Referrer-Policy: no-referrer",
  "Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "X-Frame-Options: DENY",
];
const block = (path, csp, extra = []) =>
  [path, ...common.map((h) => `  ${h}`), `  Content-Security-Policy: ${csp}; frame-ancestors 'none'`, ...extra.map((h) => `  ${h}`)].join("\n");

// One CSP per path: Cloudflare merges every matching rule, and two CSP headers would intersect.
const headers = [
  // Cloudflare Pages "pretty URLs" redirect /index.html -> /, /app/index.html -> /app/ and
  // /realistic-tracker.html -> /realistic-tracker, so both the served and the literal paths get rules.
  block("/", landing),
  block("/index.html", landing),
  block("/app/*", app),
  block("/app/", app, ["Cache-Control: no-cache"]),
  block("/realistic-tracker", single),
  block("/realistic-tracker.html", single),
  // The service worker must always be revalidated so autoUpdate sees new releases.
  ["/app/sw.js", "  Cache-Control: no-cache"].join("\n"),
  ["/app/index.html", "  Cache-Control: no-cache"].join("\n"),
  ["/app/manifest.webmanifest", "  Cache-Control: no-cache"].join("\n"),
].join("\n\n");

writeFileSync(root("dist/_headers"), `${headers}\n`);
console.log("assembled dist/index.html and dist/_headers");
