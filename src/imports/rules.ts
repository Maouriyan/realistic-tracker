import type { Row } from "@/data/schema";

type Source = Row<"importRules">["source"];

/** Rule order: oldest first, ties by id — the same order backups write rules in. */
export const byRuleOrder = (a: Row<"importRules">, b: Row<"importRules">): number =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/** The target of the first rule (in rule order) whose text appears in `text`, ignoring case. */
export function matchRule(text: string, rules: Row<"importRules">[], source: Source): string | undefined {
  const haystack = text.toLowerCase();
  return rules
    .filter((r) => r.source === source && r.match.trim() !== "")
    .sort(byRuleOrder)
    .find((r) => haystack.includes(r.match.trim().toLowerCase()))?.targetId;
}
