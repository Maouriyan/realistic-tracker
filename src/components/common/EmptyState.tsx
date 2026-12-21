import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A calm one-liner that tells the user what to do next. */
export function EmptyState({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("rounded-md border border-dashed px-3 py-4 text-center text-sm text-muted-foreground", className)}>{children}</p>;
}
