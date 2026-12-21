import { toast } from "sonner";
import { DuplicateLabelError, LabelRuleError } from "@/data/repo/labels";
import { MoneyRuleError } from "@/data/repo/money";
import { isChunkLoadError, showNewVersionToast } from "@/lib/chunks";

export type ToastAction = { label: string; onClick: () => void };
type Failure = { message: string; action?: ToastAction };

/**
 * Every UI write goes through here. On failure shows an error toast and returns undefined;
 * with `undo`, shows a toast with an Undo action after success.
 * The usual failure message says the input is still on screen; a call site where that isn't
 * true (say, the editor has closed) passes `failure` to say what did happen; as a function it is
 * asked at the moment of failure, and returning undefined keeps the usual message.
 */
export async function runWrite<T>(
  what: string,
  fn: () => Promise<T>,
  opts?: { undo?: () => Promise<void>; success?: string; failure?: Failure | (() => Failure | undefined) },
): Promise<T | undefined> {
  let result: T;
  try {
    result = await fn();
  } catch (err) {
    // A clashing or unusable label, or a broken money rule, is the user's to fix: say exactly what it was.
    if (err instanceof DuplicateLabelError || err instanceof LabelRuleError || err instanceof MoneyRuleError) {
      toast.error(err.message);
      return undefined;
    }
    console.error(err);
    // The code for this write couldn't be fetched (the app was updated): offer the reload instead.
    if (isChunkLoadError(err)) {
      showNewVersionToast();
      return undefined;
    }
    const failure = typeof opts?.failure === "function" ? opts.failure() : opts?.failure;
    if (failure) {
      const { message, action } = failure;
      if (action) toast.error(message, { action });
      else toast.error(message);
    } else {
      toast.error(`Couldn't save ${what}. Your input is still here — try again.`);
    }
    return undefined;
  }
  const { undo } = opts ?? {};
  if (undo) {
    toast(opts?.success ?? "Deleted", {
      action: {
        label: "Undo",
        onClick: () => {
          void undo().catch((err) => {
            console.error(err);
            // The undo is one transaction, so a failure leaves things as they were.
            toast.error("Couldn't undo that, so nothing changed. You can make the change by hand.");
          });
        },
      },
    });
  } else if (opts?.success) {
    toast.success(opts.success);
  }
  return result;
}
