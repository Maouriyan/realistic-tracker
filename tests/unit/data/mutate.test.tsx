import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastFn, toastError } = vi.hoisted(() => {
  const toastError = vi.fn();
  const toastSuccess = vi.fn();
  const toastFn = Object.assign(vi.fn(), { error: toastError, success: toastSuccess });
  return { toastFn, toastError };
});
vi.mock("sonner", () => ({ toast: toastFn }));

import { runWrite } from "@/data/mutate";
import { MoneyRuleError } from "@/data/repo/money";

describe("runWrite", () => {
  beforeEach(() => vi.clearAllMocks());

  it("runWrite returns value on success", async () => {
    expect(await runWrite("a habit", async () => 42)).toBe(42);
    expect(toastError).not.toHaveBeenCalled();
  });

  it("runWrite shows error toast and returns undefined on throw", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await runWrite("the habit", async () => {
      throw new Error("boom");
    });
    expect(result).toBeUndefined();
    expect(toastError).toHaveBeenCalledWith("Couldn't save the habit. Your input is still here — try again.");
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it("undo action calls undo fn", async () => {
    const undo = vi.fn(async () => {});
    await runWrite("a habit", async () => 1, { undo });
    expect(toastFn).toHaveBeenCalledTimes(1);
    const [message, options] = toastFn.mock.calls[0];
    expect(message).toBe("Deleted");
    expect(options.action.label).toBe("Undo");
    options.action.onClick();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("uses a custom success message with undo", async () => {
    await runWrite("a habit", async () => 1, { undo: async () => {}, success: "Habit archived" });
    expect(toastFn.mock.calls[0][0]).toBe("Habit archived");
  });

  it("shows a money rule's own message instead of the generic one", async () => {
    const result = await runWrite("the transaction", async () => {
      throw new MoneyRuleError("Remove the payments recorded against this first");
    });
    expect(result).toBeUndefined();
    expect(toastError).toHaveBeenCalledWith("Remove the payments recorded against this first");
  });

  it("a call site can say what really happened when a save fails, with an action", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onClick = vi.fn();
    await runWrite("your journal", async () => { throw new Error("boom"); }, {
      failure: { message: "Couldn't save your journal.", action: { label: "Copy text", onClick } },
    });
    expect(toastError).toHaveBeenCalledWith("Couldn't save your journal.", { action: { label: "Copy text", onClick } });
  });

  it("a failed undo says nothing changed, not that the input is still there", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runWrite("a habit", async () => 1, { undo: async () => { throw new Error("boom"); } });
    toastFn.mock.calls[0][1].action.onClick();
    await vi.waitFor(() => expect(toastError).toHaveBeenCalledWith("Couldn't undo that, so nothing changed. You can make the change by hand."));
  });
});

