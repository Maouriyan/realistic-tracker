import { expect, test, type Page } from "@playwright/test";

// Three years of data (about 50,000 hour rows, 3,300 transactions) in the dev server. Budgets are for the
// time from navigation to the page heading plus its first data element being visible. Timings are logged
// so a slow run can be compared with the numbers recorded in the task report.
test.use({ viewport: { width: 1400, height: 900 } });
test.describe.configure({ mode: "serial" });

const NAV_BUDGET_MS = 1000;
const POPOVER_BUDGET_MS = 100;

let page: Page;
let busyDay: string; // a recent day with hours logged

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  await page.goto("/");
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  const seeded = await page.evaluate(async () => {
    const w = window as unknown as { __seedLarge(): Promise<{ days: number; rows: Record<string, number>; ms: number }> };
    return w.__seedLarge();
  });
  console.log(`seeded ${seeded.days} days in ${seeded.ms} ms`, JSON.stringify(seeded.rows));
  expect(seeded.rows.timeSlots).toBeGreaterThan(40_000);

  busyDay = await page.evaluate(async () => {
    const a = (window as unknown as { __rt: { adapter: { list(t: string, f: unknown): Promise<{ date: string }[]> } } }).__rt.adapter;
    const to = new Date();
    const from = new Date(to.getTime() - 30 * 864e5);
    const f = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const rows = await a.list("timeSlots", { range: { field: "date", from: f(from), to: f(to) } });
    return rows[rows.length - 1]!.date;
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});

test.afterAll(() => page.context().close());

/** Click a main-nav link and time how long until `ready` is visible. */
async function timeNav(link: string, ready: () => Promise<unknown>, label: string) {
  const t0 = Date.now();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: link }).click();
  await ready();
  const ms = Date.now() - t0;
  console.log(`perf ${label}: ${ms} ms`);
  return ms;
}

test("Dashboard shows its heading and data within budget", async () => {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Day" }).click();
  await expect(page.getByRole("heading", { name: "Day", level: 1 })).toBeVisible();
  const ms = await timeNav(
    "Dashboard",
    async () => {
      await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
      await expect(page.getByRole("region", { name: "Accounts" }).getByText("Seed bank")).toBeVisible();
    },
    "dashboard",
  );
  expect(ms).toBeLessThan(NAV_BUDGET_MS);
});

test("Day shows its heading and a logged hour within budget", async () => {
  const t0 = Date.now();
  await page.goto(`/#/day?date=${busyDay}`);
  await expect(page.getByRole("heading", { name: "Day", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Hours" }).getByRole("button", { name: /^(07:00|7:00 AM), \S/ })).toBeVisible();
  const ms = Date.now() - t0;
  console.log(`perf day: ${ms} ms`);
  expect(ms).toBeLessThan(NAV_BUDGET_MS);
});

test("the hour picker opens within budget", async () => {
  // Timed inside the page, from the click to the picker's Work button being in the document, so
  // Playwright's own round trips are not counted.
  const ms = await page.evaluate(async () => {
    const cell = [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Hours"] button')].find((b) =>
      /^(08:00|8:00 AM)/.test(b.getAttribute("aria-label") ?? ""),
    )!;
    const picker = () => [...document.querySelectorAll('[role="dialog"] button[aria-pressed]')].some((b) => b.textContent?.trim() === "Work");
    if (picker()) throw new Error("the picker was already open before the click");
    const t0 = performance.now();
    cell.click();
    while (!picker()) {
      await new Promise((r) => requestAnimationFrame(r));
    }
    return performance.now() - t0;
  });
  console.log(`perf popover: ${Math.round(ms)} ms`);
  expect(ms).toBeLessThan(POPOVER_BUDGET_MS);
  await page.keyboard.press("Escape");
});

test("Reports shows its heading and an hours total within budget", async () => {
  await page.goto("/#/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  const ms = await timeNav(
    "Reports",
    async () => {
      await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
      await expect(page.getByRole("list", { name: "Hours by category" })).toBeVisible();
    },
    "reports",
  );
  expect(ms).toBeLessThan(NAV_BUDGET_MS);
});

test("every Reports tab renders three years of data within budget", async () => {
  await page.goto("/#/reports");
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible();
  for (const tab of ["Numbers", "Habits", "Mood", "Balance", "Spending", "Accounts", "Raw"]) {
    const t0 = Date.now();
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.getByRole("tabpanel").getByRole("heading", { level: 2 }).first()).toBeVisible();
    const ms = Date.now() - t0;
    console.log(`perf reports/${tab}: ${ms} ms`);
    expect(ms).toBeLessThan(NAV_BUDGET_MS);
  }
});

test("the Journal lists every entry within budget, so it needs no virtual list", async () => {
  const t0 = Date.now();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Journal" }).click();
  await expect(page.getByRole("heading", { name: "Journal", level: 1 })).toBeVisible();
  await expect(page.getByRole("list").getByRole("link").first()).toBeVisible();
  const ms = Date.now() - t0;
  console.log(`perf journal (557 entries): ${ms} ms`);
  expect(await page.getByRole("list").getByRole("link").count()).toBeGreaterThan(500);
  expect(ms).toBeLessThan(NAV_BUDGET_MS);
});
