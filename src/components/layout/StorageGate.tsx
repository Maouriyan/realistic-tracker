import { useEffect, useRef, useState, type ReactNode } from "react";
import { RestoreDialog } from "@/components/backup/RestoreDialog";
import { Button } from "@/components/ui/button";
import { StorageUnavailableError } from "@/data/adapter";
import { useAdapter } from "@/data/hooks";
import { StoragePersistedContext } from "@/data/persistence";
import { useLoadProgress } from "@/artifact/syncStore";
import { IS_ARTIFACT } from "@/lib/platform";

type State =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "refused" }
  | { kind: "unreachable"; message: string }
  | { kind: "error"; message: string };

const HOSTED_URL = __HOSTED_URL__;
const onHostedSite = () => typeof location !== "undefined" && location.origin === new URL(HOSTED_URL).origin;

/**
 * "Restore from backup" on a start-up screen. With storage that works (the data just couldn't be
 * opened) it opens the restore dialog and tries again afterwards; without, it says where to go.
 */
function RestoreAction({ storageUsable, onRestored }: { storageUsable: boolean; onRestored: () => void }) {
  const [open, setOpen] = useState(false);
  const [explain, setExplain] = useState(false);
  return (
    <div className="space-y-2">
      <Button variant="outline" onClick={() => (storageUsable ? setOpen(true) : setExplain(true))}>
        Restore from backup
      </Button>
      {explain && (
        <p role="status" className="text-sm text-muted-foreground">
          A backup can be restored only in a browser that lets Realistic Tracker save data. Open it in a normal
          window or another browser, then go to Settings → Data → Restore.
        </p>
      )}
      {storageUsable && (
        <RestoreDialog
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (!o) onRestored();
          }}
        />
      )}
    </div>
  );
}

/** Loading in the artifact build reads every saved document first; say how far it has got. */
function ArtifactLoading() {
  const docs = useLoadProgress();
  return <p role="status">{docs > 0 ? `Loading your saved data… (${docs} parts so far)` : "Loading your saved data…"}</p>;
}

function Screen({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-6 text-foreground">
      <div className="max-w-md space-y-4">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {children}
      </div>
    </main>
  );
}

export function StorageGate({ children }: { children: ReactNode }) {
  const adapter = useAdapter();
  const [state, setState] = useState<State>({ kind: "loading" });
  // Asked once per launch; kept so a re-run effect (StrictMode) still hears the answer.
  const persistAsked = useRef<Promise<boolean> | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    adapter.open().then(
      () => {
        if (cancelled) return;
        setState({ kind: "ready" });
        persistAsked.current ??= adapter.requestPersistence().catch(() => false);
        void persistAsked.current.then((granted) => {
          if (!cancelled) setPersisted(granted);
        });
      },
      (err: unknown) => {
        if (cancelled) return;
        if (err instanceof StorageUnavailableError) setState({ kind: "refused" });
        // The artifact build's storage (claudeDbAdapter) didn't answer: nothing was loaded or changed.
        else if (IS_ARTIFACT && err instanceof Error && err.name === "DbUnreachableError") setState({ kind: "unreachable", message: err.message });
        else setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [adapter, attempt]);
  const retry = () => {
    setState({ kind: "loading" });
    setAttempt((n) => n + 1);
  };

  if (state.kind === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        {IS_ARTIFACT ? <ArtifactLoading /> : <p>Loading…</p>}
      </main>
    );
  }
  if (state.kind === "unreachable") {
    return (
      <Screen title="Can't reach your saved data yet">
        <p>{state.message} Nothing was changed, and your data is safe in your Claude account.</p>
        <p>Check your connection, then try again.</p>
        <Button onClick={retry}>Retry</Button>
      </Screen>
    );
  }
  if (state.kind === "refused") {
    return (
      <Screen title="This browser won't let Realistic Tracker save data here">
        <p>
          Private or incognito windows, and some browsers that open a downloaded file directly, block
          saving. Nothing was lost.
        </p>
        {onHostedSite() ? (
          <p>Try a normal (not private) window, or another browser.</p>
        ) : (
          <p>
            <a className="font-medium text-primary underline" href={HOSTED_URL}>
              Open the online version
            </a>
          </p>
        )}
        <RestoreAction storageUsable={false} onRestored={retry} />
      </Screen>
    );
  }
  if (state.kind === "error") {
    return (
      <Screen title="Realistic Tracker couldn't start">
        <p>Something unexpected went wrong while opening your data.</p>
        <p className="rounded bg-muted p-3 font-mono text-sm">{state.message}</p>
        <p>If you have a backup file, restoring it may fix this.</p>
        <RestoreAction storageUsable onRestored={retry} />
      </Screen>
    );
  }
  return <StoragePersistedContext.Provider value={persisted}>{children}</StoragePersistedContext.Provider>;
}
