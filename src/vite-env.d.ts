/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Which build this is: set from `--mode` in vite.config.ts. "dev" for the dev server and tests. */
  readonly VITE_TARGET: "hosted" | "single" | "artifact" | "dev";
}
