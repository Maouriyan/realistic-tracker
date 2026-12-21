import * as XLSX from "xlsx";
import { ValidationError, validateRow } from "@/data/adapter";
import { balanceId, habitLogId, journalId, metricLogId, moodId, slotId, uuid } from "@/data/ids";
import { guessDefaults } from "@/data/localeDefaults";
import { CATEGORY_PALETTE } from "@/data/palette";
import type { SetupTable } from "@/data/repo/setup";
import {
  ACCOUNT_KINDS, ACCOUNT_LOG_ACTIONS, HABIT_KINDS, IMPORT_SOURCES, MONEY_CATEGORY_KINDS, RECEIVABLE_KINDS, TX_TYPES,
  emptySnapshot, type Row, type Snapshot, type TableName,
} from "@/data/schema";
import { isValidDateStr, parseDateStr } from "@/lib/dates";
import {
  LABEL_JOINER, SCHEMA_VERSION, SETUP_TYPES, SHEETS, habitHeaders, metricHeader, metricHeaders, type SheetName,
} from "./layout";

/** `row` is the 1-based Excel row number. */
export type RestoreIssue = { sheet: string; row: number; column?: string; message: string };

export type ParseResult = {
  snapshot: Snapshot;
  /** Setup items the file mentions but its Setup sheet does not define; the parser created them. */
  created: { table: SetupTable; label: string }[];
  /** Data sheets of the layout that the workbook doesn't have at all (not just empty ones). */
  missingSheets: SheetName[];
  errors: RestoreIssue[];
};

/**
 * Reads a backup workbook (see docs/backup-format.md) into a Snapshot. Pass a workbook read with
 * `XLSX.read(data, { type: "array", cellDates: true })`.
 *
 * Every row comes out schema-valid and stamped. A row whose sheet has no `updatedAt` column, or
 * whose cell is blank, gets the file's `_meta` `exportedAt` as its `updatedAt`: the row is taken to
 * be as new as the file, so a merge keeps any edit made here after the export (merge only lets a
 * strictly newer row win). When exportedAt is missing or invalid, the parse time stands in for it
 * (and the bad value is reported as an issue on _meta).
 *
 * `createdAt` is not exported for most tables; it is set to the row's own `updatedAt` cell, or to
 * exportedAt when that is blank. Rows with a problem are left out of the snapshot and listed in
 * `errors`; nothing throws for bad data.
 */
export function parseWorkbook(wb: XLSX.WorkBook): ParseResult {
  const ctx: Ctx = { issues: [], dayFirst: true, number: numberFormat("en-US") };
  const snap = emptySnapshot();
  const created: ParseResult["created"] = [];
  const read = (name: string) => readSheet(wb, name, ctx);

  // ---- _meta and Preferences first: exportedAt and the locale shape everything else ----
  const meta = new Map(read("_meta").rows.map((r) => [r.text("Key"), r] as const));
  const metaText = (key: string) => meta.get(key)?.text("Value") ?? "";
  // An unreadable exportedAt is reported on _meta; createdAt then falls back to the parse time.
  const exportedAt = meta.get("exportedAt")?.moment("Value", "exportedAt") || new Date().toISOString();

  const prefRows = read("Preferences").rows;
  const pref = new Map(prefRows.map((r) => [r.text("Key"), r] as const));
  const prefText = (key: string) => pref.get(key)?.text("Value") ?? "";
  const defaults = guessDefaults(prefText("locale") || "en-US");
  ctx.dayFirst = (prefText("locale") || "").toLowerCase() !== "en-us";
  ctx.number = numberFormat(prefText("locale") || "en-US");
  const prefMoment = (key: string) => pref.get(key)?.moment("Value", key) ?? "";

  // ---- bookkeeping shared by every sheet ----
  const seen = new Map<TableName, Set<string>>();
  /** Validates and stores a row. `natural` rows (per-day logs) overwrite an earlier row with the same id. */
  function add<T extends TableName>(table: T, rec: Rec | null, row: Row<T>, natural = false): boolean {
    if (rec?.bad) return false;
    try {
      validateRow(table, row);
    } catch (e) {
      if (!(e instanceof ValidationError)) throw e;
      ctx.issues.push({ sheet: rec?.sheet ?? "_meta", row: rec?.n ?? 1, message: e.issues.join("; ") });
      return false;
    }
    const ids = seen.get(table) ?? new Set<string>();
    seen.set(table, ids);
    const list = snap[table] as { id: string }[];
    if (ids.has(row.id)) {
      if (!natural) {
        ctx.issues.push({ sheet: rec?.sheet ?? "_meta", row: rec?.n ?? 1, column: "id", message: `Duplicate id "${row.id}"` });
        return false;
      }
      list.splice(list.findIndex((r) => r.id === row.id), 1);
    }
    ids.add(row.id);
    list.push(row);
    return true;
  }

  /** Stamps for a row whose sheet has an updatedAt column; a blank cell means "as new as the file". */
  const stamps = (rec: Rec) => {
    const updatedAt = rec.moment("updatedAt") || exportedAt;
    return { createdAt: updatedAt, updatedAt };
  };
  /** Stamps for rows whose sheet has no updatedAt column: the export moment. */
  const noStamps = { createdAt: exportedAt, updatedAt: exportedAt };

  // ---- label → id, with creation of unknown labels ----
  type LabelTable = "categories" | "habits" | "metrics" | "moneyCategories" | "weeklyTaskGroups" | "accounts";
  const labels: Record<LabelTable, Map<string, string>> = {
    categories: new Map(), habits: new Map(), metrics: new Map(),
    moneyCategories: new Map(), weeklyTaskGroups: new Map(), accounts: new Map(),
  };
  const nextOrder = (table: LabelTable) => Math.max(-1, ...(snap[table] as { sortOrder: number }[]).map((r) => r.sortOrder)) + 1;
  const colorFor = (table: LabelTable) => CATEGORY_PALETTE[labels[table].size % CATEGORY_PALETTE.length];

  /** The id for a label, creating the item when the file does not define it. */
  function resolve(table: LabelTable, label: string, extra: Record<string, unknown> = {}): string {
    const key = norm(label);
    const known = labels[table].get(key);
    if (known) return known;
    const base = { id: uuid(), ...noStamps, sortOrder: nextOrder(table), archived: false };
    const label_ = label.trim();
    const row =
      table === "categories" ? { ...base, label: label_, color: colorFor(table), countsAsSleep: false }
      : table === "habits" ? { ...base, label: label_, kind: "build", target: 1, unit: null }
      : table === "metrics" ? { ...base, label: label_, unit: "", decimals: 2 }
      : table === "moneyCategories" ? { ...base, label: label_, kind: "expense", color: colorFor(table), monthlyBudget: null }
      : table === "weeklyTaskGroups" ? { ...base, label: label_, color: colorFor(table) }
      : { ...base, name: label_, kind: "bank", balance: 0 };
    if (add(table, null, { ...row, ...extra } as never)) {
      labels[table].set(key, base.id);
      created.push({ table, label: label_ });
    }
    return base.id;
  }

  // ---- Setup ----
  const setupTable: Record<string, "categories" | "habits" | "metrics" | "moneyCategories" | "weeklyTaskGroups"> = {
    "time category": "categories", habit: "habits", metric: "metrics",
    "money category": "moneyCategories", "weekly group": "weeklyTaskGroups",
  };
  const setupRows = read("Setup").rows;
  const typeNames = SETUP_TYPES.join(", ");
  for (const [type, table] of Object.entries(setupTable)) {
    const mine = setupRows.filter((r) => norm(r.text("Type")) === type);
    const items = mine.map((rec) => ({
      rec,
      order: rec.num("Order"),
      make: (sortOrder: number) => {
        const label = rec.text("Label");
        if (!label) rec.problem("Label", "Label is required");
        const common = { id: rec.text("id") || uuid(), label, sortOrder, archived: rec.bool("Archived"), createdAt: rec.moment("Created") || exportedAt, updatedAt: rec.moment("updatedAt") || exportedAt };
        const color = rec.text("Color") || colorFor(table);
        switch (table) {
          case "categories": return { ...common, color, countsAsSleep: rec.bool("Counts as sleep") };
          case "habits":
            return { ...common, kind: rec.pick("Kind", HABIT_KINDS, "build"), target: rec.num("Target") ?? 1, unit: rec.text("Unit") || null };
          case "metrics": return { ...common, unit: rec.text("Unit"), decimals: rec.num("Decimals") ?? 0 };
          case "moneyCategories":
            return { ...common, color, kind: rec.pick("Kind", MONEY_CATEGORY_KINDS, "expense"), monthlyBudget: rec.num("Monthly budget") };
          default: return { ...common, color };
        }
      },
    }));
    for (const { rec, row } of ordered(items)) {
      const label = (row as { label: string }).label;
      if (label && labels[table].has(norm(label))) rec.problem("Label", `Duplicate label "${label}"`);
      if (add(table, rec, row as never)) labels[table].set(norm((row as { label: string }).label), (row as { id: string }).id);
    }
  }
  for (const rec of setupRows) {
    if (!(norm(rec.text("Type")) in setupTable)) rec.problem("Type", `Type must be one of: ${typeNames}`);
  }

  // ---- Accounts ----
  for (const { rec, row } of ordered(
    read("Accounts").rows.map((rec) => ({
      rec,
      order: rec.num("Order"),
      make: (sortOrder: number): Row<"accounts"> => {
        const name = rec.text("Name");
        if (!name) rec.problem("Name", "Name is required");
        return {
          id: rec.text("id") || uuid(), name, kind: rec.pick("Kind", ACCOUNT_KINDS, "bank") ?? "bank", balance: rec.num("Balance") ?? 0,
          sortOrder, archived: rec.bool("Archived"), ...stamps(rec),
        };
      },
    })),
  )) {
    if (row.name && labels.accounts.has(norm(row.name))) rec.problem("Name", `Duplicate account "${row.name}"`);
    if (add("accounts", rec, row)) labels.accounts.set(norm(row.name), row.id);
  }
  const accountId = (label: string) => (label ? resolve("accounts", label) : null);

  // ---- Hours ----
  const hours = read("Hours");
  const halves = hours.headers.flatMap((h) => {
    const m = /^(\d{1,2}):(00|30)$/.exec(h);
    return m && Number(m[1]) < 24 ? [{ header: h, hour: Number(m[1]), half: (m[2] === "30" ? 1 : 0) as 0 | 1 }] : [];
  });
  for (const rec of hours.rows) {
    const date = rec.date("Date", true);
    if (!date) continue;
    for (const { header, hour, half } of halves) {
      const cell = rec.text(header);
      if (!cell) continue;
      const parts = labels.categories.has(norm(cell)) ? [cell] : cell.split(LABEL_JOINER);
      for (const label of parts.map((p) => p.trim()).filter(Boolean)) {
        const categoryId = resolve("categories", label);
        add("timeSlots", rec, { id: slotId(date, hour, half, categoryId), date, hour, half, categoryId, ...noStamps }, true);
      }
    }
  }

  // ---- Habits ----
  const habits = read("Habits");
  const habitColumns = columnIds(
    habits.headers, ["Date"],
    habitHeaders(sortedByOrder(snap.habits).map((h) => h.label)),
    sortedByOrder(snap.habits).map((h) => h.id),
    (header) => resolve("habits", header),
  );
  for (const rec of habits.rows) {
    const date = rec.date("Date", true);
    if (!date) continue;
    for (const [header, habitId] of habitColumns) {
      const count = rec.num(header);
      if (count !== null) add("habitLogs", rec, { id: habitLogId(date, habitId), date, habitId, count, ...noStamps }, true);
    }
  }

  // ---- Daily ----
  const daily = read("Daily");
  const metricsInOrder = sortedByOrder(snap.metrics);
  const metricColumns = columnIds(
    daily.headers, ["Date", "Mood", "Balance"],
    metricHeaders(metricsInOrder.map((m) => metricHeader(m.label, m.unit))),
    metricsInOrder.map((m) => m.id),
    (header) => {
      const m = /^(.*?)\s*\(([^()]*)\)$/.exec(header);
      const label = m?.[1] || header;
      const known = labels.metrics.get(norm(label));
      return known ?? resolve("metrics", label, { unit: m?.[1] ? m[2].trim() : "" });
    },
  );
  for (const rec of daily.rows) {
    const date = rec.date("Date", true);
    if (!date) continue;
    const score = rec.num("Mood");
    if (score !== null) {
      if (!Number.isInteger(score) || score < 1 || score > 5) rec.problem("Mood", "Mood must be 1–5");
      else add("moods", rec, { id: moodId(date), date, score, ...noStamps }, true);
    }
    const amount = rec.num("Balance");
    if (amount !== null) add("dailyBalances", rec, { id: balanceId(date), date, amount, ...noStamps }, true);
    for (const [header, metricId] of metricColumns) {
      const value = rec.num(header);
      if (value !== null) add("metricLogs", rec, { id: metricLogId(date, metricId), date, metricId, value, ...noStamps }, true);
    }
  }

  // ---- Transactions ----
  for (const rec of read("Transactions").rows) {
    const type = rec.pick("Type", TX_TYPES);
    const date = rec.date("Date", true);
    const amount = rec.num("Amount");
    if (amount === null && !rec.bad) rec.problem("Amount", "Amount is required");
    if (rec.bad || !type || !date || amount === null) continue;
    const category = rec.text("Category");
    add("transactions", rec, {
      id: rec.text("id") || uuid(), date, amount, type, reimbursable: rec.bool("Get back"),
      moneyCategoryId: category ? resolve("moneyCategories", category, type === "income" ? { kind: "income" } : {}) : null,
      accountId: accountId(rec.text("Account")), toAccountId: accountId(rec.text("To account")),
      note: rec.raw("Note"), importBatchId: rec.text("Import batch") || null, importHash: rec.text("Import hash") || null,
      ...stamps(rec),
    });
  }

  // ---- Owed to me, Owed payments ----
  const receivableIds = new Set<string>();
  const receivablesByWho = new Map<string, string[]>();
  for (const rec of read("Owed to me").rows) {
    const date = rec.date("Date", true);
    const who = rec.text("Who");
    if (!who) rec.problem("Who", "Who is required");
    const amount = rec.num("Amount");
    if (amount === null && !rec.bad) rec.problem("Amount", "Amount is required");
    const kind = rec.pick("Kind", RECEIVABLE_KINDS, "lent");
    const dueDate = rec.date("Due date", false);
    const settled = rec.date("Settled", false);
    if (rec.bad || !date || amount === null || !kind) continue;
    const id = rec.text("id") || uuid();
    const fromAccount = rec.text("From account");
    const ok = add("receivables", rec, {
      id, who, kind, reason: rec.raw("Reason"), amount, date, dueDate,
      fromAccountId: accountId(fromAccount), transactionId: rec.text("Expense id") || null,
      settledAt: settled ? parseDateStr(settled).toISOString() : null, archived: rec.bool("Archived"), ...stamps(rec),
    });
    if (!ok) continue;
    receivableIds.add(id);
    receivablesByWho.set(norm(who), [...(receivablesByWho.get(norm(who)) ?? []), id]);
  }
  for (const rec of read("Owed payments").rows) {
    const date = rec.date("Date", true);
    const amount = rec.num("Amount");
    if (amount === null && !rec.bad) rec.problem("Amount", "Amount is required");
    let receivableId = rec.text("Owed id");
    if (receivableId && !receivableIds.has(receivableId)) rec.problem("Owed id", `No row in Owed to me has id "${receivableId}"`);
    if (!receivableId) {
      const matches = receivablesByWho.get(norm(rec.text("Who"))) ?? [];
      if (matches.length === 1) receivableId = matches[0];
      else rec.problem("Owed id", matches.length ? `"${rec.text("Who")}" owes you more than once; fill in Owed id` : "Owed id is required");
    }
    if (rec.bad || !date || amount === null) continue;
    add("receivablePayments", rec, {
      id: rec.text("id") || uuid(), receivableId, date, amount, toAccountId: accountId(rec.text("Into account")),
      note: rec.raw("Note"), ...noStamps,
    });
  }

  // ---- Account history ----
  for (const rec of read("Account history").rows) {
    const at = rec.moment("When");
    if (!at && !rec.bad) rec.problem("When", "When is required");
    const action = rec.pick("Action", ACCOUNT_LOG_ACTIONS);
    const balance = rec.num("Balance");
    if (balance === null && !rec.bad) rec.problem("Balance", "Balance is required");
    const account = rec.text("Account");
    if (!account) rec.problem("Account", "Account is required");
    if (rec.bad || !action || balance === null) continue;
    add("accountLogs", rec, {
      id: rec.text("id") || uuid(), accountId: resolve("accounts", account), at, action, balance,
      previousBalance: rec.num("Previous balance"), ...noStamps,
    });
  }

  // ---- Tasks: a row belongs to the block with its Block id; a row without one joins the block of the
  // same date, title, start and end (so a task typed into an exported block lands in it), else makes one ----
  type BlockDraft = { id: string; date: string; title: string; start: string; end: string; order: number | null; rec: Rec; tasks: { rec: Rec; text: string; done: boolean; order: number | null; id: string }[] };
  const blocks: BlockDraft[] = [];
  const blockById = new Map<string, BlockDraft>();
  const blockBySig = new Map<string, BlockDraft>();
  const sigOf = (b: Pick<BlockDraft, "date" | "title" | "start" | "end">) => `${b.date}|${norm(b.title)}|${b.start}|${b.end}`;
  const taskRows: { rec: Rec; fields: Pick<BlockDraft, "date" | "title" | "start" | "end">; blockId: string }[] = [];
  for (const rec of read("Tasks").rows) {
    const date = rec.date("Date", true);
    const title = rec.text("Block");
    if (!title) rec.problem("Block", "Block is required");
    const start = rec.time("Start");
    const end = rec.time("End");
    const blockId = rec.text("Block id");
    if (rec.bad || !date || !start || !end) continue;
    taskRows.push({ rec, fields: { date, title, start, end }, blockId });
  }
  // rows with a Block id first, so the rows without one can find their block wherever it sits in the sheet
  for (const { rec, fields, blockId } of [...taskRows.filter((r) => r.blockId), ...taskRows.filter((r) => !r.blockId)]) {
    let block = blockId ? blockById.get(blockId) : blockBySig.get(sigOf(fields));
    if (!block) {
      block = { ...fields, id: blockId || uuid(), order: rec.num("Block order"), rec, tasks: [] };
      blocks.push(block);
      if (blockId) blockById.set(blockId, block);
      if (!blockBySig.has(sigOf(block))) blockBySig.set(sigOf(block), block);
    }
    const text = rec.raw("Task");
    if (text.trim()) block.tasks.push({ rec, text, done: rec.bool("Done"), order: rec.num("Order"), id: rec.text("id") || uuid() });
  }
  const byDate = new Map<string, BlockDraft[]>();
  for (const b of blocks) byDate.set(b.date, [...(byDate.get(b.date) ?? []), b]);
  for (const day of byDate.values()) {
    const blockRows = ordered(day.map((b) => ({ rec: b.rec, order: b.order, make: (sortOrder: number) => ({ b, sortOrder }) })));
    for (const { row: { b, sortOrder } } of blockRows) {
      const block = { id: b.id, date: b.date, title: b.title, start: b.start, end: b.end, sortOrder, ...noStamps };
      if (!add("taskBlocks", b.rec, block)) continue;
      const taskRows = ordered(b.tasks.map((t) => ({ rec: t.rec, order: t.order, make: (sortOrder: number) => ({ t, sortOrder }) })));
      for (const { rec, row } of taskRows) {
        add("dailyTasks", rec, { id: row.t.id, blockId: b.id, text: row.t.text, done: row.t.done, sortOrder: row.sortOrder, ...noStamps });
      }
    }
  }

  // ---- Weekly tasks ----
  const weekly = new Map<string, { rec: Rec; order: number | null; make: (sortOrder: number) => Row<"weeklyTasks"> }[]>();
  for (const rec of read("Weekly tasks").rows) {
    const weekStart = rec.date("Week start", true);
    const group = rec.text("Group");
    if (!group) rec.problem("Group", "Group is required");
    const text = rec.raw("Task");
    if (!text.trim()) rec.problem("Task", "Task is required");
    if (rec.bad || !weekStart) continue;
    const groupId = resolve("weeklyTaskGroups", group);
    const id = rec.text("id") || uuid();
    const done = rec.bool("Done");
    const st = stamps(rec);
    const bucket = `${weekStart}|${groupId}`;
    weekly.set(bucket, [...(weekly.get(bucket) ?? []), {
      rec, order: rec.num("Order"),
      make: (sortOrder) => ({ id, weekStart, groupId, text, done, sortOrder, ...st }),
    }]);
  }
  for (const items of weekly.values()) for (const { rec, row } of ordered(items)) add("weeklyTasks", rec, row);

  // ---- Journal ----
  for (const rec of read("Journal").rows) {
    const date = rec.date("Date", true);
    const text = rec.raw("Text");
    if (date && text.trim()) add("journal", rec, { id: journalId(date), date, text, ...noStamps }, true);
  }

  // ---- Import rules: the Order column is the rule's position, oldest first; createdAt keeps it ----
  const ruleRows = read("Import rules").rows.map((rec) => ({
    rec,
    order: rec.num("Order"),
    make: (rank: number) => {
      const source = rec.pick("Source", IMPORT_SOURCES);
      const match = rec.text("Keyword");
      if (!match) rec.problem("Keyword", "Keyword is required");
      const target = rec.text("Target");
      if (!target) rec.problem("Target", "Target is required");
      return { source, match, target, rank, id: rec.text("id") || uuid() };
    },
  }));
  const exportedMs = Date.parse(exportedAt);
  const rules = ordered(ruleRows);
  for (const { rec, row } of rules) {
    if (rec.bad || !row.source) continue;
    const targetId = resolve(row.source === "calendar" ? "categories" : "moneyCategories", row.target);
    const createdAt = Number.isNaN(exportedMs) ? exportedAt : new Date(exportedMs - (rules.length - 1 - row.rank)).toISOString();
    add("importRules", rec, { id: row.id, source: row.source, match: row.match, targetId, createdAt, updatedAt: exportedAt });
  }

  // ---- Preferences ----
  if (prefRows.length) {
    const num = (key: string) => pref.get(key)?.num("Value") ?? null;
    add("settings", pref.get("locale") ?? prefRows[0], {
      id: "settings",
      createdAt: prefMoment("createdAt") || exportedAt,
      updatedAt: prefMoment("updatedAt") || exportedAt,
      appName: prefText("appName") || "Realistic Tracker",
      currency: prefText("currency") || defaults.currency,
      locale: prefText("locale") || defaults.locale,
      weightUnit: (prefText("weightUnit") || defaults.weightUnit) as "kg" | "lb",
      weekStart: (prefText("weekStart") || defaults.weekStart) as "mon" | "sun",
      clock: (prefText("clock") || defaults.clock) as "12h" | "24h",
      theme: (prefText("theme") || "system") as "light" | "dark" | "system",
      backupReminderDays: num("backupReminderDays") ?? 7,
      lastBackupAt: prefMoment("lastBackupAt") || null,
      onboarded: pref.get("onboarded")?.bool("Value") ?? false,
      schemaVersion: num("schemaVersion") ?? SCHEMA_VERSION,
      firstUsedAt: prefMoment("firstUsedAt") || null,
      backupSnoozedUntil: prefMoment("backupSnoozedUntil") || null,
    });
  }

  // ---- _meta JSON ----
  const layoutText = metaText("dashboardLayout");
  if (layoutText) {
    const json = parseJson(layoutText, meta.get("dashboardLayout")!, ctx);
    if (json && typeof json === "object") {
      const { layouts, hidden } = json as Pick<Row<"dashboardLayout">, "layouts" | "hidden">;
      add("dashboardLayout", meta.get("dashboardLayout")!, { id: "layout", ...noStamps, layouts, hidden });
    }
  }
  const mappingsText = metaText("importMappings");
  if (mappingsText) {
    const rec = meta.get("importMappings")!;
    const json = parseJson(mappingsText, rec, ctx);
    if (Array.isArray(json)) {
      for (const m of json as { id?: string; updatedAt?: string; bankName: string; mapping: unknown }[]) {
        const updatedAt = m.updatedAt ? normalizeMoment(m.updatedAt) : exportedAt;
        if (updatedAt === null) {
          ctx.issues.push({ sheet: rec.sheet, row: rec.n, column: "Value", message: `importMappings updatedAt ${MOMENT_HINT}` });
          continue;
        }
        add("importMappings", rec, {
          id: m.id || uuid(), createdAt: updatedAt, updatedAt, bankName: m.bankName, mapping: m.mapping,
        });
      }
    } else if (json !== undefined) rec.problem("Value", "importMappings must be a JSON array");
  }

  const missingSheets = SHEETS.map((s) => s.name).filter((n) => n !== "_meta" && !wb.SheetNames.includes(n));
  return { snapshot: snap, created, missingSheets, errors: ctx.issues };
}

// ---------------------------------------------------------------------------------------------

type Ctx = { issues: RestoreIssue[]; dayFirst: boolean; number: NumberFormat };
type Cell = XLSX.CellObject;

const norm = (s: string) => s.trim().toLowerCase();

const sortedByOrder = <T extends { sortOrder: number; id: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Items keep their file order. Those with an Order get it; blanks go after the highest one, in file
 * order. Returns each item's `make(sortOrder)` result next to its record.
 */
function ordered<R extends { rec: Rec; order: number | null; make: (sortOrder: number) => unknown }>(
  items: R[],
): { rec: Rec; row: ReturnType<R["make"]> }[] {
  let next = Math.max(-1, ...items.map((i) => i.order ?? -1)) + 1;
  return items.map((i) => ({ rec: i.rec, row: i.make(i.order ?? next++) as ReturnType<R["make"]> }));
}

/**
 * Maps the grid's own headers to ids. Headers expected from the file's Setup rows (`expected`, parallel
 * to `ids`) resolve to those ids; any other header is an unknown label, passed to `unknown`.
 */
function columnIds(
  headers: string[], fixed: string[], expected: string[], ids: string[], unknown: (header: string) => string,
): Map<string, string> {
  const known = new Map(expected.map((h, i) => [norm(h), ids[i]] as const));
  const skip = new Set(fixed.map(norm));
  const out = new Map<string, string>();
  for (const h of headers) {
    if (skip.has(norm(h))) continue;
    out.set(h, known.get(norm(h)) ?? unknown(h));
  }
  return out;
}

function parseJson(text: string, rec: Rec, ctx: Ctx): unknown {
  try {
    return JSON.parse(text);
  } catch {
    ctx.issues.push({ sheet: rec.sheet, row: rec.n, column: "Value", message: "Value is not valid JSON" });
    return undefined;
  }
}

const isBlank = (c: Cell | undefined) => !c || c.t === "z" || (c.t === "s" && String(c.v).trim() === "");

const ERROR_TEXT: Record<number, string> = {
  0: "#NULL!", 7: "#DIV/0!", 15: "#VALUE!", 23: "#REF!", 29: "#NAME?", 36: "#NUM!", 42: "#N/A", 43: "#GETTING_DATA",
};
const errorText = (c: Cell) => c.w ?? ERROR_TEXT[c.v as number] ?? `error ${String(c.v)}`;

const MOMENT_HINT = "must be an ISO 8601 date and time with Z or an offset, such as 2026-12-21T08:00:00.000Z";
const ISO_MOMENT = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;
/** A full ISO 8601 date-time with Z or an offset, as the canonical UTC string; null if it is anything else. */
function normalizeMoment(s: string): string | null {
  const t = s.trim();
  const ms = ISO_MOMENT.test(t) && isValidDateStr(t.slice(0, 10)) ? Date.parse(t) : NaN; // Date.parse rolls Feb 31 into March
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

type NumberFormat = { decimal: string; group: string; indian: boolean };
/** The decimal mark and grouping of a locale (en-US when it is not a valid one). */
function numberFormat(locale: string): NumberFormat {
  let parts: Intl.NumberFormatPart[];
  try {
    parts = new Intl.NumberFormat(locale).formatToParts(12345678.5);
  } catch {
    parts = new Intl.NumberFormat("en-US").formatToParts(12345678.5);
  }
  const ints = parts.filter((p) => p.type === "integer").map((p) => p.value.length);
  return {
    decimal: parts.find((p) => p.type === "decimal")?.value ?? ".",
    group: parts.find((p) => p.type === "group")?.value ?? ",",
    indian: ints.slice(1, -1).includes(2), // 1,23,45,678
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CURRENCY = String.raw`(?:\p{Sc}|[A-Z]{3})`;

/**
 * Number text as a person types it: an optional currency symbol or 3-letter code at either end,
 * "-", U+2212 or "(...)" for negative, and the locale's grouping and decimal mark. Null if anything else.
 */
function parseNumberText(raw: string, fmt: NumberFormat): number | null {
  let s = raw.trim();
  let negative = false;
  const paren = /^\((.*)\)$/s.exec(s);
  if (paren) {
    negative = true;
    s = paren[1].trim();
  }
  let signed = false;
  const sign = () => {
    const m = signed ? null : /^([-\u2212+])\s*/.exec(s);
    if (!m) return;
    signed = true;
    negative ||= m[1] !== "+";
    s = s.slice(m[0].length);
  };
  sign();
  s = s.replace(new RegExp(`^${CURRENCY}\\s*`, "u"), "");
  sign();
  s = s.replace(new RegExp(`\\s*${CURRENCY}$`, "u"), "").trim();
  const g = /^[\s\u00a0\u202f]$/.test(fmt.group) ? "[ \\u00a0\\u202f]" : escapeRe(fmt.group);
  const d = escapeRe(fmt.decimal);
  const int = `(?:\\d+|\\d{1,3}(?:${g}\\d{3})+${fmt.indian ? `|\\d{1,2}(?:${g}\\d{2})*${g}\\d{3}` : ""})`;
  if (!new RegExp(`^(?:${int}(?:${d}\\d+)?|${d}\\d+)$`).test(s)) return null;
  const n = Number(s.replace(new RegExp(g, "g"), "").replace(fmt.decimal, "."));
  return Number.isFinite(n) ? (negative && n ? -n : n) : null;
}
const isDateFormatted = (c: Cell) => c.t === "n" && typeof c.z === "string" && XLSX.SSF.is_date(c.z);

function cellText(c: Cell): string {
  if (c.t === "d") return (c.v as Date).toISOString();
  if (c.t === "b") return c.v ? "TRUE" : "FALSE";
  return c.v === undefined ? "" : String(c.v);
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** The calendar day of a date cell or date text (YYYY-MM-DD), or undefined if it is not a real date. */
function dayOf(c: Cell, dayFirst: boolean): string | undefined {
  let day: string | undefined;
  if (c.t === "d") {
    const d = c.v as Date;
    day = Number.isNaN(d.getTime()) ? undefined : d.toISOString().slice(0, 10); // UTC midnight of the day
  } else if (isDateFormatted(c)) {
    day = new Date(Date.UTC(1899, 11, 30) + Math.floor(c.v as number) * 86_400_000).toISOString().slice(0, 10);
  } else if (c.t === "s") {
    const s = String(c.v).trim();
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) day = s;
    else if (m) {
      const [a, b] = [Number(m[1]), Number(m[2])];
      day = `${m[3]}-${pad2(dayFirst ? b : a)}-${pad2(dayFirst ? a : b)}`;
    }
  }
  return day && isValidDateStr(day) ? day : undefined;
}

class Rec {
  bad = false;

  constructor(
    readonly sheet: string,
    readonly n: number,
    private cells: Map<string, Cell>,
    private ctx: Ctx,
  ) {}

  problem(column: string, message: string) {
    this.bad = true;
    if (this.errored.has(norm(column)) && message.endsWith("is required")) return; // the error cell is the cause
    this.ctx.issues.push({ sheet: this.sheet, row: this.n, column, message });
  }

  private errored = new Set<string>();

  /** The cell, or undefined when blank or when it shows an error (which is reported once). */
  private cell(col: string) {
    const c = this.cells.get(norm(col));
    if (c?.t !== "e") return c;
    if (!this.errored.has(norm(col))) {
      this.errored.add(norm(col));
      this.problem(col, `Cell shows ${errorText(c)}; fix or clear it`);
    }
    return undefined;
  }

  /** The cell as text, untrimmed ("" when blank). */
  raw(col: string): string {
    const c = this.cell(col);
    return c ? cellText(c) : "";
  }

  text(col: string): string {
    return this.raw(col).trim();
  }

  /** A full ISO 8601 date-time, normalised to UTC with milliseconds; blank is "". `name` is what the message calls it. */
  moment(col: string, name = col): string {
    const s = this.text(col);
    if (!s) return "";
    const iso = normalizeMoment(s);
    if (iso === null) this.problem(col, `${name} ${MOMENT_HINT}`);
    return iso ?? "";
  }

  bool(col: string): boolean {
    const c = this.cell(col);
    if (isBlank(c)) return false;
    if (c!.t === "b") return c!.v === true;
    return /^(yes|true|1|x)$/i.test(cellText(c!).trim());
  }

  /** A number; blank is null. Text with a currency symbol or thousands separators is accepted. */
  num(col: string): number | null {
    const c = this.cell(col);
    if (isBlank(c)) return null;
    let n: number | null | undefined;
    if (c!.t === "n") n = c!.v as number;
    else if (c!.t === "s") {
      n = parseNumberText(String(c!.v), this.ctx.number);
    }
    if (typeof n !== "number" || !Number.isFinite(n)) {
      this.problem(col, `${col} must be a number, not "${cellText(c!).trim()}"`);
      return null;
    }
    return n;
  }

  date(col: string, required: boolean): string | null {
    const c = this.cell(col);
    if (isBlank(c)) {
      if (required) this.problem(col, `${col} is required`);
      return null;
    }
    const day = dayOf(c!, this.ctx.dayFirst);
    if (!day) this.problem(col, `"${cellText(c!).trim()}" is not a real date; use YYYY-MM-DD`);
    return day ?? null;
  }

  /** A time of day as HH:mm. Accepts "9:30", "09:30" and an Excel time cell. */
  time(col: string): string | null {
    const c = this.cell(col);
    if (isBlank(c)) {
      this.problem(col, `${col} is required`);
      return null;
    }
    let minutes = NaN;
    if (c!.t === "n") minutes = Math.round((c!.v as number) * 1440);
    else if (c!.t === "d") minutes = (c!.v as Date).getUTCHours() * 60 + (c!.v as Date).getUTCMinutes();
    else {
      const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(cellText(c!).trim());
      if (m) minutes = Number(m[1]) * 60 + Number(m[2]);
    }
    if (!(minutes >= 0 && minutes < 1440)) {
      this.problem(col, `${col} must be a time such as 09:30`);
      return null;
    }
    return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
  }

  /** One of `allowed` (case-insensitive). Blank gives `fallback`, or an error when there is none. */
  pick<T extends string>(col: string, allowed: readonly T[], fallback?: T): T | null {
    const s = this.text(col);
    if (this.errored.has(norm(col))) return null;
    if (!s && fallback) return fallback;
    const hit = allowed.find((a) => a === s.toLowerCase());
    if (hit) return hit;
    this.problem(col, `${col} must be ${allowed.join(", ")}${s ? `, not "${s}"` : ""}`);
    return null;
  }
}

type SheetData = { headers: string[]; rows: Rec[] };

function readSheet(wb: XLSX.WorkBook, name: string, ctx: Ctx): SheetData {
  const ws = wb.Sheets[name];
  if (!ws?.["!ref"]) return { headers: [], rows: [] };
  const range = XLSX.utils.decode_range(ws["!ref"]);
  const headerAt = (c: number) => {
    const cell = ws[XLSX.utils.encode_cell({ r: range.s.r, c })] as Cell | undefined;
    if (cell?.t === "e") ctx.issues.push({ sheet: name, row: range.s.r + 1, message: `Header cell shows ${errorText(cell)}; fix or clear it` });
    return cell && cell.t !== "e" && !isBlank(cell) ? cellText(cell).trim() : "";
  };
  const columns = Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) => ({ c: range.s.c + i, header: headerAt(range.s.c + i) }))
    .filter((x, i, all) => x.header && all.findIndex((y) => norm(y.header) === norm(x.header)) === i);
  const rows: Rec[] = [];
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const cells = new Map<string, Cell>();
    for (const { c, header } of columns) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })] as Cell | undefined;
      if (!isBlank(cell)) cells.set(norm(header), cell!);
    }
    if (cells.size) rows.push(new Rec(name, r + 1, cells, ctx));
  }
  return { headers: columns.map((x) => x.header), rows };
}
