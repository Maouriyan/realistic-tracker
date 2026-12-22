// Dev-only: fills the open database with a believable 90-day demo history, used to take the README
// screenshots (`npm run screenshots`). DataProvider exposes it in dev builds as `window.__seedDemo()`;
// production builds never include it. Everything here is made up.
import type { StorageAdapter } from "@/data/adapter";
import { balanceId, habitLogId, journalId, metricLogId, moodId, slotId } from "@/data/ids";
import type { Row } from "@/data/schema";
import { balanceDeltas } from "@/domain/money";
import { addDays, toDateStr, weekStartOf, type DateStr } from "@/lib/dates";

const DAYS = 90;

const JOURNAL = [
  "Finished the quarterly report a day early. Long walk after dinner.",
  "Slow start, but the afternoon focus block went well.",
  "Cooked a proper dinner and called my parents.",
  "Too many meetings. Kept the evening free and read for an hour.",
  "Gym before work. Felt sharp all morning.",
  "Lazy Sunday. Farmers market, then a nap.",
  "Paid the card off and set next month's grocery budget.",
];

/** Small deterministic generator, so every run produces the same screenshots. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Seeds the demo history ending today. Needs onboarding to have run with the "Working professional"
 * starter set, whose category, habit, metric and money-category names it looks up.
 */
export async function seedDemo(a: StorageAdapter): Promise<{ days: number }> {
  const rand = rng(7);
  const at = new Date().toISOString();
  const stamp = { createdAt: at, updatedAt: at };
  const today = toDateStr(new Date());

  const categories = await a.list("categories");
  const cat = (label: string) => {
    const c = categories.find((x) => x.label === label);
    if (!c) throw new Error(`seedDemo needs the "${label}" category (Working professional starter set).`);
    return c.id;
  };
  const habits = await a.list("habits");
  const habit = (label: string) => habits.find((h) => h.label === label);
  const metrics = await a.list("metrics");
  const metric = (label: string) => metrics.find((m) => m.label === label);
  const moneyCats = await a.list("moneyCategories");
  const money = (label: string) => moneyCats.find((m) => m.label === label)!.id;
  const groups = (await a.list("weeklyTaskGroups")).filter((g) => !g.archived).sort((x, y) => x.sortOrder - y.sortOrder);
  const settings = (await a.list("settings"))[0];

  // Monthly budgets on a few spending categories.
  const budgets: Record<string, number> = { Groceries: 450, "Eating out": 180, Entertainment: 90, Shopping: 150, Transport: 120 };
  await a.putMany(
    "moneyCategories",
    moneyCats.map((m) => (m.label in budgets ? { ...m, monthlyBudget: budgets[m.label]!, updatedAt: at } : m)),
  );

  const bank: Row<"accounts"> = { id: "demo-bank", name: "Everyday account", kind: "bank", balance: 1850, sortOrder: 1, archived: false, ...stamp };
  const savings: Row<"accounts"> = { id: "demo-savings", name: "Savings", kind: "savings", balance: 6400, sortOrder: 2, archived: false, ...stamp };
  const card: Row<"accounts"> = { id: "demo-card", name: "Credit card", kind: "credit_card", balance: 0, sortOrder: 3, archived: false, ...stamp };
  const cash: Row<"accounts"> = { id: "demo-cash", name: "Cash", kind: "cash", balance: 60, sortOrder: 4, archived: false, ...stamp };
  const accounts = [bank, savings, card, cash];
  const byId = new Map(accounts.map((x) => [x.id, x]));
  const kinds = new Map(accounts.map((x) => [x.id, x.kind]));

  const rows = {
    timeSlots: [] as Row<"timeSlots">[], habitLogs: [] as Row<"habitLogs">[], moods: [] as Row<"moods">[],
    metricLogs: [] as Row<"metricLogs">[], dailyBalances: [] as Row<"dailyBalances">[],
    transactions: [] as Row<"transactions">[], journal: [] as Row<"journal">[],
  };

  const weekday = [
    [0, 7, "Sleep"], [7, 8, "Getting ready"], [8, 9, "Commute/Travel"], [9, 12, "Deep work"], [12, 13, "Food"],
    [13, 15, "Meetings"], [15, 17, "Work"], [17, 18, "Commute/Travel"], [18, 19, "Exercise"], [19, 20, "Food"],
    [20, 21, "Partner"], [21, 22, "Learning"], [22, 23, "Rest"], [23, 24, "Sleep"],
  ] as const;
  const weekend = [
    [0, 8, "Sleep"], [8, 9, "Getting ready"], [9, 11, "Hobbies"], [11, 12, "Chores"], [12, 14, "Family"],
    [14, 16, "Friends"], [16, 17, "Exercise"], [17, 19, "Food"], [19, 22, "Partner"], [22, 23, "Rest"], [23, 24, "Sleep"],
  ] as const;

  let weight = 176.4;
  let txN = 0;
  for (let i = DAYS - 1; i >= 0; i--) {
    const date: DateStr = addDays(today, -i);
    const dow = new Date(`${date}T12:00:00`).getDay();
    const isWeekend = dow === 0 || dow === 6;
    const dom = Number(date.slice(8));

    // Hours: today is filled up to the morning only, like a day still in progress.
    const plan = isWeekend ? weekend : weekday;
    const lastHour = i === 0 ? 11 : 24;
    for (const [from, to, label] of plan) {
      for (let hour = from; hour < Math.min(to, lastHour); hour++) {
        let id = cat(label);
        if (label === "Deep work" && rand() < 0.15) id = cat("Meetings");
        if (label === "Learning" && rand() < 0.4) id = cat("Rest");
        if (label === "Exercise" && rand() < 0.3) id = cat("Rest");
        for (const half of [0, 1] as const) rows.timeSlots.push({ id: slotId(date, hour, half, id), date, hour, half, categoryId: id, ...stamp });
      }
    }

    rows.moods.push({ id: moodId(date), date, score: Math.min(5, Math.max(1, Math.round(3.4 + (rand() - 0.4) * 2.6))), ...stamp });

    const log = (label: string, p: number, count: () => number) => {
      const h = habit(label);
      if (h && rand() < p) rows.habitLogs.push({ id: habitLogId(date, h.id), date, habitId: h.id, count: count(), ...stamp });
    };
    log("Exercise", isWeekend ? 0.5 : 0.7, () => 1);
    log("Meditate", 0.55, () => 1);
    log("Drink water", 0.95, () => 4 + Math.floor(rand() * 5));
    log("Read", 0.6, () => 1);
    log("Junk food", 0.18, () => 1);

    weight = weight - 0.05 + (rand() - 0.5) * 0.6;
    const w = metric("Weight");
    if (w && rand() < 0.85) rows.metricLogs.push({ id: metricLogId(date, w.id), date, metricId: w.id, value: Math.round(weight * 10) / 10, ...stamp });
    const s = metric("Steps");
    if (s) rows.metricLogs.push({ id: metricLogId(date, s.id), date, metricId: s.id, value: Math.round(4000 + rand() * (isWeekend ? 9000 : 6000)), ...stamp });

    if (i === 0 || rand() < 0.45) rows.journal.push({ id: journalId(date), date, text: JOURNAL[(DAYS - i) % JOURNAL.length]!, ...stamp });

    // Money.
    const txs: Row<"transactions">[] = [];
    const tx = (type: Row<"transactions">["type"], amount: number, category: string | null, accountId: string, note: string, toAccountId: string | null = null) =>
      txs.push({
        id: `demo:tx:${++txN}`, date, amount: Math.round(amount * 100) / 100, type, reimbursable: false,
        moneyCategoryId: category ? money(category) : null, accountId, toAccountId, note, importBatchId: null, importHash: null, ...stamp,
      });
    if (dom === 1) tx("income", 4200, "Salary", bank.id, "Salary");
    if (dom === 2) tx("expense", 1450, "Rent/Bills", bank.id, "Rent");
    if (dom === 5) tx("transfer", 400, null, bank.id, "Monthly saving", savings.id);
    if (dom === 12) tx("expense", 64.5, "Rent/Bills", bank.id, "Phone and internet");
    if (dom === 8) tx("transfer", 120, null, bank.id, "Cash withdrawal", cash.id);
    if (dom === 20 && card.balance > 0) tx("transfer", card.balance, null, bank.id, "Pay off card", card.id);
    if (dow === 6 || dow === 3) tx("expense", 38 + rand() * 50, "Groceries", card.id, "Groceries");
    if (rand() < 0.35) tx("expense", 12 + rand() * 30, "Eating out", card.id, rand() < 0.5 ? "Lunch with team" : "Takeaway");
    if (!isWeekend && rand() < 0.6) tx("expense", 2.75, "Transport", card.id, "Train");
    if (rand() < 0.25) tx("expense", 4.5, "Eating out", cash.id, "Coffee");
    if (rand() < 0.08) tx("expense", 15 + rand() * 25, "Entertainment", card.id, "Cinema");
    if (rand() < 0.06) tx("expense", 20 + rand() * 60, "Shopping", card.id, "Clothes");
    if (rand() < 0.04) tx("expense", 9 + rand() * 30, "Health", card.id, "Pharmacy");
    for (const t of txs) {
      for (const d of balanceDeltas(t, kinds)) {
        const acc = byId.get(d.accountId)!;
        acc.balance = Math.round((acc.balance + d.delta) * 100) / 100;
      }
    }
    rows.transactions.push(...txs);
    rows.dailyBalances.push({ id: balanceId(date), date, amount: bank.balance, ...stamp });
  }

  // Money owed to me: a friend's share of tickets, a work trip to claim back, and one already paid back.
  const receivables: Row<"receivables">[] = [
    {
      id: "demo:recv:1", who: "Sam", kind: "lent", reason: "Concert tickets", amount: 85, date: addDays(today, -9), dueDate: addDays(today, 12),
      fromAccountId: bank.id, transactionId: null, settledAt: null, archived: false, ...stamp,
    },
    {
      id: "demo:recv:2", who: "Work", kind: "reimbursement", reason: "Client visit: train and hotel", amount: 236.4, date: addDays(today, -6), dueDate: addDays(today, 20),
      fromAccountId: card.id, transactionId: null, settledAt: null, archived: false, ...stamp,
    },
    {
      id: "demo:recv:3", who: "Priya", kind: "lent", reason: "Dinner split", amount: 32, date: addDays(today, -15), dueDate: null,
      fromAccountId: null, transactionId: null, settledAt: null, archived: false, ...stamp,
    },
    {
      id: "demo:recv:4", who: "Lee", kind: "lent", reason: "Taxi home", amount: 24, date: addDays(today, -30), dueDate: null,
      fromAccountId: null, transactionId: null, settledAt: `${addDays(today, -26)}T12:00:00.000Z`, archived: false, ...stamp,
    },
  ];
  const payments: Row<"receivablePayments">[] = [
    { id: "demo:pay:1", receivableId: "demo:recv:3", date: addDays(today, -10), amount: 12, toAccountId: null, note: "Part paid", ...stamp },
    { id: "demo:pay:2", receivableId: "demo:recv:4", date: addDays(today, -26), amount: 24, toAccountId: null, note: "", ...stamp },
  ];

  // Today's plan and this week's tasks.
  const blocks: Row<"taskBlocks">[] = [
    { id: "demo:block:1", date: today, title: "Morning focus", start: "09:00", end: "12:00", sortOrder: 0, ...stamp },
    { id: "demo:block:2", date: today, title: "Errands", start: "17:30", end: "18:30", sortOrder: 1, ...stamp },
  ];
  const daily: Row<"dailyTasks">[] = [
    { id: "demo:dt:1", blockId: "demo:block:1", text: "Draft the project proposal", done: true, sortOrder: 0, ...stamp },
    { id: "demo:dt:2", blockId: "demo:block:1", text: "Review pull requests", done: false, sortOrder: 1, ...stamp },
    { id: "demo:dt:3", blockId: "demo:block:2", text: "Pick up the dry cleaning", done: false, sortOrder: 0, ...stamp },
    { id: "demo:dt:4", blockId: "demo:block:2", text: "Groceries for the week", done: false, sortOrder: 1, ...stamp },
  ];
  const week = weekStartOf(today, settings?.weekStart ?? "mon");
  const weeklyText = [
    ["Ship the onboarding redesign", "Plan Q1 goals", "Draft the team offsite agenda", "Review the yearly budget"],
    ["Reply to the landlord", "Book dentist", "Renew car insurance"],
    ["Expense report", "Update CV"],
    ["Call grandma", "Plan weekend hike"],
  ];
  const weekly: Row<"weeklyTasks">[] = groups.flatMap((g, gi) =>
    (weeklyText[gi] ?? []).map((text, k) => ({
      id: `demo:wt:${g.id}:${k}`, weekStart: week, groupId: g.id, text, done: k === 0, sortOrder: k, ...stamp,
    })),
  );

  await a.putMany("accounts", accounts);
  for (const [table, list] of Object.entries(rows)) await a.putMany(table as keyof typeof rows, list as never);
  await a.putMany("receivables", receivables);
  await a.putMany("receivablePayments", payments);
  await a.putMany("taskBlocks", blocks);
  await a.putMany("dailyTasks", daily);
  await a.putMany("weeklyTasks", weekly);
  return { days: DAYS };
}
