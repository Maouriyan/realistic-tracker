import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1400, height: 900 } });

async function startOnDashboard(page: Page) {
  await page.goto("/");
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Clock" })).toBeVisible();
}

const box = async (page: Page, name: string) => (await page.getByRole("region", { name }).boundingBox())!;

test("a dragged widget and a hidden widget are still that way after a reload", async ({ page }) => {
  await startOnDashboard(page);
  const before = await box(page, "Clock");

  // Drag the Clock by its title bar to the empty space two rows down, past the Quote widget.
  const handle = page.getByRole("region", { name: "Clock" }).getByRole("heading", { name: "Clock" });
  const h = (await handle.boundingBox())!;
  await page.mouse.move(h.x + 10, h.y + 10);
  await page.mouse.down();
  await page.mouse.move(h.x + 400, h.y + 60, { steps: 12 });
  await page.mouse.move(h.x + 520, h.y + 160, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await box(page, "Clock")).x).not.toBe(before.x);

  await page.getByRole("button", { name: "Hide Quote" }).click();
  await expect(page.getByRole("region", { name: "Quote" })).toHaveCount(0);
  await page.waitForTimeout(1200); // past the 800 ms debounce, and the grid's move animation
  const moved = await box(page, "Clock");

  await page.reload();
  await expect(page.getByRole("region", { name: "Clock" })).toBeVisible();
  await expect.poll(() => box(page, "Clock")).toMatchObject({ x: moved.x, y: moved.y });
  await expect(page.getByRole("region", { name: "Quote" })).toHaveCount(0);
  await page.getByRole("button", { name: "Customize" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Quote" })).toHaveAttribute("aria-checked", "false");
});

test("the default dashboard fits one 1400 × 900 screen without scrolling", async ({ page }) => {
  await startOnDashboard(page);
  await page.waitForTimeout(300);
  const { scrollHeight, innerHeight } = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  expect(scrollHeight).toBeLessThanOrEqual(innerHeight);
});

test("the overdue banner links to the Owed to me section", async ({ page }) => {
  await startOnDashboard(page);
  await page.evaluate(async () => {
    const a = (window as unknown as { __rt: { adapter: { put: (t: string, r: unknown) => Promise<void> } } }).__rt.adapter;
    const at = new Date().toISOString();
    await a.put("receivables", {
      id: "r1", who: "Sam", kind: "lent", reason: "", amount: 40, date: "2020-01-01", dueDate: "2020-02-01",
      fromAccountId: null, transactionId: null, settledAt: null, archived: false, createdAt: at, updatedAt: at,
    });
  });
  await page.getByRole("status").getByRole("link", { name: "See who owes you" }).click();
  await expect(page.getByRole("heading", { name: "Money", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Owed to me" })).toBeInViewport();
});
