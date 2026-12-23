// Writes the pages around the Claude artifact build (run after `vite build --mode artifact`):
//
//   dist-artifact/index.html   loads ./app.js and ./app.css: for a multi-file artifact that carries them
//   dist-artifact/loader.html  loads them from jsDelivr (the npm package below): the page a buyer publishes
//   dist-artifact/PROMPT.md    what a buyer pastes into Claude to make their own copy (also artifact/PROMPT.md)
//   dist-artifact/package/     the npm package `realistic-tracker` that jsDelivr serves the files from
//
// The loader is tiny on purpose: Claude has to write it out in full when it publishes a buyer's copy.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const out = path.join(root, "dist-artifact");
const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
for (const f of ["app.js", "app.css"]) {
  if (!fs.existsSync(path.join(out, f))) throw new Error(`dist-artifact/${f} is missing: run vite build --mode artifact first`);
}

const CDN = `https://cdn.jsdelivr.net/npm/realistic-tracker@${version}/artifact`;
const CAPABILITIES = '{"db":{},"user":{},"downloads":true,"ui":{"claims":"all"}}';
const SEARCH =
  "A private personal tracker for hours, habits, mood, tasks, a journal and money, with a dashboard of widgets. " +
  "You log each half-hour of your day, tick habits, note spending and money owed to you, and read weekly reports. " +
  "A calm app look in light and dark. Also called a life tracker, time tracker, habit tracker or budget planner.";

/** The page: a first paint while the app loads, and a message if it can't. */
function page(base) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Realistic Tracker</title>
<meta name="claude:search" content="${SEARCH}">
<link rel="stylesheet" href="${base}/app.css" crossorigin>
<style>:root{color-scheme:light dark}#rt-boot{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;font:16px/1.5 system-ui,sans-serif;color:#5b6470}</style>
</head>
<body>
<div id="root"><p id="rt-boot" role="status">Loading your tracker…</p></div>
<script>
function rtFail(){var b=document.getElementById("rt-boot");if(b&&!window.__rtStarted)b.textContent="The tracker couldn\\u2019t load. Check your connection, then reload the page."}
setTimeout(rtFail,30000);
</script>
<script type="module" src="${base}/app.js" crossorigin onerror="rtFail()"></script>
</body>
</html>
`;
}

const index = page(".");
const loader = page(CDN);
if (Buffer.byteLength(loader) > 3000) throw new Error(`loader.html is ${Buffer.byteLength(loader)} bytes; keep it under 3 KB`);
fs.writeFileSync(path.join(out, "index.html"), index);
fs.writeFileSync(path.join(out, "loader.html"), loader);

const prompt = `Please make me my own copy of Realistic Tracker as an artifact.

1. Publish the HTML below, exactly as it is, as a new artifact page titled "Realistic Tracker". Don't change or shorten it.
2. Give the page these capabilities: ${CAPABILITIES}
   (db keeps my data in my own private part of the page's storage, user tells it who I am, downloads lets me save backup files, ui gives it the whole frame).
3. Then give me the link.

\`\`\`html
${loader.trimEnd()}
\`\`\`
`;
fs.writeFileSync(path.join(out, "PROMPT.md"), prompt);
// A copy in the repo, so buyers can read it on GitHub. It changes only with the version.
fs.mkdirSync(path.join(root, "artifact"), { recursive: true });
fs.writeFileSync(path.join(root, "artifact", "PROMPT.md"), prompt);

// The npm package jsDelivr serves the app from.
const pkg = path.join(out, "package");
fs.rmSync(pkg, { recursive: true, force: true });
fs.mkdirSync(path.join(pkg, "artifact"), { recursive: true });
for (const f of ["app.js", "app.css", "loader.html"]) fs.copyFileSync(path.join(out, f), path.join(pkg, "artifact", f));
fs.copyFileSync(path.join(out, "PROMPT.md"), path.join(pkg, "artifact", "PROMPT.md"));
fs.writeFileSync(
  path.join(pkg, "package.json"),
  `${JSON.stringify(
    {
      name: "realistic-tracker",
      version,
      description: "Realistic Tracker for Claude artifacts: the app files a Realistic Tracker artifact page loads.",
      license: "UNLICENSED",
      homepage: "https://github.com/Maouriyan/realistic-tracker",
      files: ["artifact/", "README.md"],
    },
    null,
    2,
  )}\n`,
);
fs.writeFileSync(
  path.join(pkg, "README.md"),
  `# Realistic Tracker for Claude

These are the files that a Realistic Tracker page in Claude loads: \`artifact/app.js\` and \`artifact/app.css\`.
There is nothing to install. To make your own copy in Claude, paste \`artifact/PROMPT.md\` into a chat with Claude.

Your data is saved in your own Claude account, in a part of the page's storage that only you can read.

More: https://github.com/Maouriyan/realistic-tracker
`,
);

console.log(`artifact pages written (loader ${Buffer.byteLength(loader)} bytes, version ${version})`);
