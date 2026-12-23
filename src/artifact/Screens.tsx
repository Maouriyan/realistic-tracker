import type { ReactNode } from "react";

export function ArtifactScreen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="max-w-md space-y-4">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

/** Without a signed-in viewer there is no private place to keep data, so nothing opens. */
export function SignedOut({ outsideClaude = false }: { outsideClaude?: boolean }) {
  return outsideClaude ? (
    <ArtifactScreen title="Open this tracker in Claude">
      <p>This page runs inside Claude. Open it from your Claude account, signed in.</p>
    </ArtifactScreen>
  ) : (
    <ArtifactScreen title="Open this tracker in Claude while signed in">
      <p>Your data is saved in your own Claude account, so the tracker needs you signed in to open it.</p>
    </ArtifactScreen>
  );
}

/** Someone else's copy: this viewer can't save here, so it says how to get their own. */
export function NotYours() {
  return (
    <ArtifactScreen title="This is someone else's copy of the tracker">
      <p>
        Everyone keeps their own copy in their own Claude account, so each person's data stays private. You can't save
        anything in this one.
      </p>
      <p>Making your own copy takes a minute: ask whoever shared this page for the Realistic Tracker instructions.</p>
    </ArtifactScreen>
  );
}

export function Connecting({ slow }: { slow: boolean }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-center text-muted-foreground">
      <p role="status">{slow ? "Still connecting to Claude… this can take a minute." : "Connecting to Claude…"}</p>
    </main>
  );
}
