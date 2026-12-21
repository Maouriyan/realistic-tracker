import { useEffect, useRef, useState, type ReactNode } from "react";
import { StorageUnavailableError } from "@/data/adapter";
import { useAdapter } from "@/data/hooks";
import { StoragePersistedContext } from "@/data/persistence";

type State = { kind: "loading" } | { kind: "ready" } | { kind: "refused" } | { kind: "error"; message: string };

const HOSTED_URL = "https://realistic-tracker.pages.dev/app/";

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
        else setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [adapter]);

  if (state.kind === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        <p>Loading…</p>
      </main>
    );
  }
  if (state.kind === "refused") {
    return (
      <Screen title="This browser won't let Realistic Tracker save data here">
        <p>
          Private or incognito windows, and some browsers that open a downloaded file directly, block
          saving. Nothing was lost.
        </p>
        <p>
          <a className="font-medium text-primary underline" href={HOSTED_URL}>
            Open the online version
          </a>
        </p>
        <p className="text-sm text-muted-foreground">If you have a backup file, you can restore it there.</p>
      </Screen>
    );
  }
  if (state.kind === "error") {
    return (
      <Screen title="Realistic Tracker couldn't start">
        <p>Something unexpected went wrong while opening your data.</p>
        <p className="rounded bg-muted p-3 font-mono text-sm">{state.message}</p>
      </Screen>
    );
  }
  return <StoragePersistedContext.Provider value={persisted}>{children}</StoragePersistedContext.Provider>;
}
