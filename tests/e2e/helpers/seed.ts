import { expect, type Page } from "@playwright/test";

export const PAGES = ["dashboard", "day", "week", "calendar", "journal", "money", "reports", "settings"] as const;

/** Completes onboarding through the UI, then seeds enough data for charts, grids and banners to render. */
export async function startSeeded(page: Page, theme: "light" | "dark" = "light") {
  await page.goto("/");
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page.evaluate(async (theme) => {
    type A = {
      list(t: string): Promise<Record<string, unknown>[]>;
      put(t: string, r: unknown): Promise<void>;
    };
    const a = (window as unknown as { __rt: { adapter: A } }).__rt.adapter;
    const at = new Date().toISOString();
    const stamp = { createdAt: at, updatedAt: at };
    const day = (offset: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offset);
      const p = (n: number) => String(n).padStart(2, "0");
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    };
    const put = (t: string, r: Record<string, unknown>) => a.put(t, { ...stamp, ...r });

    const settings = (await a.list("settings"))[0]!;
    await a.put("settings", { ...settings, theme });

    const cats = await a.list("categories");
    const habits = await a.list("habits");
    const metrics = await a.list("metrics");
    const moneyCats = await a.list("moneyCategories");

    await put("accounts", { id: "acc1", name: "Main bank", kind: "bank", balance: 1200, sortOrder: 0, archived: false });
    await put("accounts", { id: "acc2", name: "Visa", kind: "credit_card", balance: 150, sortOrder: 1, archived: false });

    for (let i = 0; i < 60; i++) {
      const date = day(-i);
      const cat = cats[i % cats.length]!;
      for (let h = 8; h < 12; h++) {
        await put("timeSlots", { id: `ts:${date}:${h}:0:${cat.id}`, date, hour: h, half: 0, categoryId: cat.id });
      }
      if (i % 3 !== 0) await put("moods", { id: `mood:${date}`, date, score: (i % 5) + 1 });
      for (const [j, hb] of habits.entries()) {
        if ((i + j) % 2 === 0) await put("habitLogs", { id: `hl:${date}:${hb.id}`, date, habitId: hb.id, count: 1 });
      }
      for (const m of metrics) {
        await put("metricLogs", { id: `ml:${date}:${m.id}`, date, metricId: m.id, value: 60 + (i % 7) });
      }
      await put("dailyBalances", { id: `bal:${date}`, date, amount: 1000 + i * 5 });
      if (i < 40) {
        const mc = moneyCats.find((c) => c.kind === "expense")!;
        await put("transactions", {
          id: `tx${i}`, date, amount: 10 + i, type: "expense", reimbursable: false,
          moneyCategoryId: mc.id, accountId: "acc1", toAccountId: null, note: `Seed ${i}`,
          importBatchId: null, importHash: null,
        });
      }
    }
    await put("journal", { id: `j:${day(0)}`, date: day(0), text: "A quiet day. Got things done." });
    await put("journal", { id: `j:${day(-1)}`, date: day(-1), text: "Slow morning, good evening." });

    await put("receivables", {
      id: "r1", who: "Sam", kind: "lent", reason: "Dinner", amount: 40, date: "2020-01-01", dueDate: "2020-02-01",
      fromAccountId: null, transactionId: null, settledAt: null, archived: false,
    });
    await put("receivables", {
      id: "r2", who: "Priya", kind: "reimbursement", reason: "Train tickets", amount: 90, date: day(-5), dueDate: null,
      fromAccountId: null, transactionId: null, settledAt: null, archived: false,
    });
    await put("receivables", {
      id: "r3", who: "Lee", kind: "lent", reason: "Lunch", amount: 20, date: day(-30), dueDate: null,
      fromAccountId: null, transactionId: null, settledAt: at, archived: false,
    });

    await put("taskBlocks", { id: "tb1", date: day(0), title: "Morning focus", start: "09:00", end: "11:00", sortOrder: 0 });
    await put("dailyTasks", { id: "dt1", blockId: "tb1", text: "Write the report", done: false, sortOrder: 0 });
    await put("dailyTasks", { id: "dt2", blockId: "tb1", text: "Reply to email", done: true, sortOrder: 1 });
    await put("weeklyTaskGroups", { id: "wg1", label: "Home", color: "#bfdbfe", sortOrder: 0, archived: false });
    await put("weeklyTasks", { id: "wt1", weekStart: day(-((new Date().getDay() + 6) % 7)), groupId: "wg1", text: "Fix the shelf", done: false, sortOrder: 0 });
  }, theme);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

/** Waits until a page has rendered its main heading and settled. */
export async function openPage(page: Page, route: string) {
  await page.goto(`/#/${route}`);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await page.waitForTimeout(700); // chart and grid entry animations
}
