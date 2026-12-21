import { toast } from "sonner";
import { DuplicateLabelError } from "@/data/repo/labels";
import { MoneyRuleError } from "@/data/repo/money";

/**
 * Every UI write goes through here. On failure shows an error toast and returns undefined;
 * with `undo`, shows a toast with an Undo action after success.
 */
export async function runWrite<T>(
  what: string,
  fn: () => Promise<T>,
  opts?: { undo?: () => Promise<void>; success?: string },
): Promise<T | undefined> {
  let result: T;
  try {
    result = await fn();
  } catch (err) {
    // A clashing label or a broken money rule is the user's to fix, so say exactly what it was.
    if (err instanceof DuplicateLabelError || err instanceof MoneyRuleError) {
      toast.error(err.message);
      return undefined;
    }
    console.error(err);
    toast.error(`Couldn't save ${what}. Your input is still here — try again.`);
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
            toast.error(`Couldn't undo. Your input is still here — try again.`);
          });
        },
      },
    });
  } else if (opts?.success) {
    toast.success(opts.success);
  }
  return result;
}
