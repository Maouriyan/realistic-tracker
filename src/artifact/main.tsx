import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryHistory } from "@tanstack/react-router";
import "@/lib/zodConfig";
import "@/styles.css";
import { App } from "@/App";
import { connectSync } from "@/artifact/syncStore";
import { artifactSaver, type Downloads } from "@/artifact/saver";
import { Connecting, NotYours, SignedOut } from "@/artifact/Screens";
import type { ClaudeDb } from "@/data/claudeDb";
import { createClaudeDbAdapter } from "@/data/claudeDbAdapter";
import { setFileSaver } from "@/lib/platform";

/**
 * Entry point of the Claude artifact build. The page loads this module; Claude's runtime gives it
 * `window.claude.use(name)`. Data lives in the viewer's own private db subtree, data/users/<id>.
 */
interface ClaudeRuntime {
  use(name: string): Promise<unknown>;
}
interface UserCapability {
  id(): Promise<string | null>;
  isOwner(): Promise<boolean>;
  can(name: string): Promise<boolean | null>;
}

const root = createRoot(document.getElementById("root")!);
const show = (node: ReactNode) => root.render(<StrictMode>{node}</StrictMode>);
(window as { __rtStarted?: boolean }).__rtStarted = true;

async function start() {
  const claude = (window as { claude?: ClaudeRuntime }).claude;
  if (typeof claude?.use !== "function") {
    show(<SignedOut outsideClaude />);
    return;
  }
  show(<Connecting slow={false} />);
  const slow = setTimeout(() => show(<Connecting slow />), 15_000);
  const [db, user] = (await Promise.all([claude.use("db"), claude.use("user")])) as [ClaudeDb | null, UserCapability | null];
  const uid = user ? await user.id() : null;
  clearTimeout(slow);
  if (!db || !user || !uid) {
    show(<SignedOut />);
    return;
  }
  // The owner of the page can always save in their own subtree; a colleague the page lets write
  // can too. Anyone else (an outside visitor with the link) can only read, so nothing would save.
  if (!(await user.isOwner()) && (await user.can("data.write")) !== true) {
    show(<NotYours />);
    return;
  }
  let downloads: Promise<Downloads | null> | null = null;
  setFileSaver(artifactSaver(() => (downloads ??= claude.use("downloads") as Promise<Downloads | null>)));
  const adapter = createClaudeDbAdapter(db, uid);
  connectSync(adapter);
  show(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/"] })} />);
}

void start().catch((err: unknown) => {
  console.error(err);
  show(<SignedOut />);
});
