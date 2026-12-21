import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastFn, toastError } = vi.hoisted(() => {
  const toastError = vi.fn();
  const toastFn = Object.assign(vi.fn(), { error: toastError, success: vi.fn() });
  return { toastFn, toastError };
});
vi.mock("sonner", () => ({ toast: toastFn }));

import { isChunkLoadError, listenForChunkErrors, loadChunk, showNewVersionToast } from "@/lib/chunks";
import { runWrite } from "@/data/mutate";

const chunkError = () => new TypeError("Failed to fetch dynamically imported module: https://x/app/assets/export-abc.js");

describe("lazy chunk failures", () => {
  beforeEach(() => vi.clearAllMocks());

  it("recognises the browsers' failed-import errors", () => {
    expect(isChunkLoadError(chunkError())).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(isChunkLoadError(new Error("disk full"))).toBe(false);
  });

  it("offers a reload (never reloading by itself) and rethrows", async () => {
    await expect(loadChunk(() => Promise.reject(chunkError()))).rejects.toThrow(/dynamically imported/);
    expect(toastFn).toHaveBeenCalledTimes(1);
    const [message, options] = toastFn.mock.calls[0];
    expect(message).toBe("A new version is ready — reload to continue");
    expect(options).toMatchObject({ id: "new-version", action: { label: "Reload" } });
  });

  it("the Reload button reloads", () => {
    const reload = vi.fn();
    showNewVersionToast(reload);
    expect(reload).not.toHaveBeenCalled();
    toastFn.mock.calls[0][1].action.onClick();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("other errors pass through without the reload toast", async () => {
    await expect(loadChunk(() => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    expect(toastFn).not.toHaveBeenCalled();
  });

  it("Vite's preload error event shows it too", () => {
    const stop = listenForChunkErrors();
    window.dispatchEvent(new Event("vite:preloadError"));
    stop();
    window.dispatchEvent(new Event("vite:preloadError"));
    expect(toastFn).toHaveBeenCalledTimes(1);
  });

  it("a write that fails to load its code shows the reload toast, not “Your input is still here”", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runWrite("your backup", () => loadChunk(() => Promise.reject(chunkError())));
    expect(toastFn).toHaveBeenCalledWith("A new version is ready — reload to continue", expect.anything());
    expect(toastError).not.toHaveBeenCalled();
  });
});
