// Dev-only: fills the open database with a realistic multi-year history so performance can be measured.
// DataProvider exposes it in dev builds as `window.__seedLarge()`; production builds never include it.
import type { StorageAdapter } from "@/data/adapter";
import { balanceId, habitLogId, journalId, metricLogId, moodId, slotId } from "@/data/ids";
import type { Row, TableName } from "@/data/schema";
import { balanceDeltas } from "@/domain/money";
import { addDays, toDateStr, weekStartOf, type DateStr } from "@/lib/dates";

const BATCH = 5000;
const BANK_START = 5000;
const CARD_START = 0;
const NOTES = ["Coffee", "Lunch", "Bus pass", "Groceries", "Pharmacy", "Cinema", "Books", "Taxi", "Snacks"];
const SENTENCES = [
  "A quiet day, got the main things done.",
  "Slow morning, better afternoon.",
  "Went for a long walk after work and cleared my head.",
  "Too many meetings; the evening was for resting.",
  "Cooked dinner for the family and read for a while.",
];

/** Small deterministic generator, so two seeds of the same size produce the same data. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

async function putBatched<T extends TableName>(a: StorageAdapter, table: T, rows: Row<T>[]) {
  for (let i = 0; i < rows.length; i += BATCH) await a.putMany(table, rows.slice(i, i + BATCH));
}

export interface SeedSummary {
  days: number;
  rows: Record<string, number>;
  ms: number;
}

/**
 * Seeds `years` of history ending today. Needs onboarding to have run (it reuses the starter categories,
 * habits, metrics and money categories, and tops habits/metrics up to 6 and 3). Re-running overwrites the
 * same ids, so it never duplicates rows.
 */
export async function seedLarge(a: StorageAdapter, years = 3): Promise<SeedSummary> {
  const t0 = performance.now();
  const rand = rng(42);
  const at = new Date().toISOString();
  const stamp = { createdAt: at, updatedAt: at };
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)]!;

  const settings = (await a.list("settings"))[0];
  const weekStart = settings?.weekStart ?? "mon";
  const categories = (await a.list("categories")).filter((c) => !c.archived);
  if (categories.length === 0) throw new Error("seedLarge needs onboarding to have run first.");
  const sleep = categories.find((c) => c.countsAsSleep) ?? categories[0]!;
  const awake = categories.filter((c) => c.id !== sleep.id);
  const expenseCats = (await a.list("moneyCategories")).filter((c) => c.kind === "expense" && !c.archived);
  const incomeCat = (await a.list("moneyCategories")).find((c) => c.kind === "income" && !c.archived);
  const groups = (await a.list("weeklyTaskGroups")).filter((g) => !g.archived);

  // Top habits up to 6 and metrics up to 3.
  const habits = (await a.list("habits")).filter((h) => !h.archived);
  for (let i = habits.length; i < 6; i++) {
    const h: Row<"habits"> = { id: `seed-habit-${i}`, label: `Seed habit ${i + 1}`, kind: "build", target: 1, unit: null, sortOrder: 100 + i, archived: false, ...stamp };
    await a.put("habits", h);
    habits.push(h);
  }
  const metrics = (await a.list("metrics")).filter((m) => !m.archived);
  for (let i = metrics.length; i < 3; i++) {
    const m: Row<"metrics"> = { id: `seed-metric-${i}`, label: `Seed number ${i + 1}`, unit: "", decimals: 0, sortOrder: 100 + i, archived: false, ...stamp };
    await a.put("metrics", m);
    metrics.push(m);
  }

  const bank: Row<"accounts"> = { id: "seed-bank", name: "Seed bank", kind: "bank", balance: BANK_START, sortOrder: 90, archived: false, ...stamp };
  const card: Row<"accounts"> = { id: "seed-card", name: "Seed card", kind: "credit_card", balance: CARD_START, sortOrder: 91, archived: false, ...stamp };
  const kinds = new Map<string, Row<"accounts">["kind"]>([[bank.id, bank.kind], [card.id, card.kind]]);

  const today = toDateStr(new Date());
  const days = Math.round(years * 365);
  const out = {
    timeSlots: [] as Row<"timeSlots">[], habitLogs: [] as Row<"habitLogs">[], moods: [] as Row<"moods">[],
    metricLogs: [] as Row<"metricLogs">[], dailyBalances: [] as Row<"dailyBalances">[],
    transactions: [] as Row<"transactions">[], receivables: [] as Row<"receivables">[],
    receivablePayments: [] as Row<"receivablePayments">[], journal: [] as Row<"journal">[],
    weeklyTasks: [] as Row<"weeklyTasks">[],
  };
  let running = BANK_START; // what the bank shows at the end of each day, for dailyBalances

  for (let i = days - 1; i >= 0; i--) {
    const date: DateStr = addDays(today, -i);
    const dom = Number(date.slice(8));

    if (rand() < 0.9) {
      for (let hour = 0; hour < 24; hour++) {
        for (const half of [0, 1] as const) {
          const cat = hour < 7 ? sleep : pick(awake);
          out.timeSlots.push({ id: slotId(date, hour, half, cat.id), date, hour, half, categoryId: cat.id, ...stamp });
        }
      }
    }
    if (rand() < 0.8) out.moods.push({ id: moodId(date), date, score: 1 + Math.floor(rand() * 5), ...stamp });
    for (const h of habits) {
      if (rand() < 0.6) out.habitLogs.push({ id: habitLogId(date, h.id), date, habitId: h.id, count: 1 + Math.floor(rand() * h.target), ...stamp });
    }
    for (const [j, m] of metrics.entries()) {
      out.metricLogs.push({ id: metricLogId(date, m.id), date, metricId: m.id, value: Math.round((60 + j * 1000 + rand() * 10) * 10) / 10, ...stamp });
    }
    if (rand() < 0.5) out.journal.push({ id: journalId(date), date, text: `${pick(SENTENCES)} ${pick(SENTENCES)}`, ...stamp });

    const txs: Row<"transactions">[] = [];
    const tx = (n: number, fields: Pick<Row<"transactions">, "amount" | "type" | "moneyCategoryId" | "accountId" | "note"> & { toAccountId?: string }) =>
      txs.push({ id: `seed:tx:${date}:${n}`, date, reimbursable: false, toAccountId: null, importBatchId: null, importHash: null, ...fields, ...stamp });
    for (let n = 0; n < 3; n++) {
      tx(n, {
        amount: Math.round((3 + rand() * 40) * 100) / 100, type: "expense",
        moneyCategoryId: pick(expenseCats).id, accountId: rand() < 0.7 ? bank.id : card.id, note: pick(NOTES),
      });
    }
    if (dom === 1 && incomeCat) tx(3, { amount: 4500, type: "income", moneyCategoryId: incomeCat.id, accountId: bank.id, note: "Salary" });
    if (dom === 15) tx(4, { amount: 300, type: "transfer", moneyCategoryId: null, accountId: bank.id, toAccountId: card.id, note: "Pay card" });
    for (const t of txs) {
      for (const d of balanceDeltas(t, kinds)) {
        const acc = d.accountId === bank.id ? bank : card;
        acc.balance = Math.round((acc.balance + d.delta) * 100) / 100;
        if (acc === bank) running = acc.balance;
      }
    }
    out.transactions.push(...txs);
    out.dailyBalances.push({ id: balanceId(date), date, amount: running, ...stamp });

    // Two receivables a month; most are paid back within 30 days.
    if (dom === 3 || dom === 17) {
      const amount = Math.round(20 + rand() * 180);
      const paid = rand() < 0.85 && addDays(date, 20) <= today;
      const rid = `seed:recv:${date}`;
      const payDate = addDays(date, 5 + Math.floor(rand() * 25));
      out.receivables.push({
        id: rid, who: pick(["Sam", "Priya", "Lee", "Ana"]), kind: "lent", reason: "Seed loan", amount, date, dueDate: null,
        fromAccountId: null, transactionId: null, settledAt: paid ? `${payDate}T12:00:00.000Z` : null, archived: false, ...stamp,
      });
      if (paid) out.receivablePayments.push({ id: `seed:pay:${date}`, receivableId: rid, date: payDate, amount, toAccountId: null, note: "", ...stamp });
    }
  }

  // Weekly tasks: a few per week.
  if (groups.length > 0) {
    const first = weekStartOf(addDays(today, -days), weekStart);
    for (let w = first; w <= today; w = addDays(w, 7)) {
      for (let k = 0; k < 3; k++) {
        out.weeklyTasks.push({ id: `seed:wt:${w}:${k}`, weekStart: w, groupId: groups[k % groups.length]!.id, text: `Weekly task ${k + 1}`, done: w < today && rand() < 0.7, sortOrder: k, ...stamp });
      }
    }
  }

  await a.putMany("accounts", [bank, card]);
  for (const t of Object.keys(out) as (keyof typeof out)[]) await putBatched(a, t, out[t] as never);

  return { days, rows: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])), ms: Math.round(performance.now() - t0) };
}
