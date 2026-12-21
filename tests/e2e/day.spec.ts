import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 900 } });

test("log 07:00 as Work, tick a habit, add an expense — all persist after reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("radio", { name: /Working professional/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Day" }).click();
  await expect(page.getByRole("heading", { name: "Day", level: 1 })).toBeVisible();

  // two columns: Hours on the left, right-column sections evenly spaced
  const names = ["Habits", "Mood", "Numbers", "Balance today", "Money", "Tasks", "Journal"];
  const boxes = [];
  for (const n of names) boxes.push((await page.getByRole("region", { name: n }).boundingBox())!);
  const hoursBox = (await page.getByRole("region", { name: "Hours" }).boundingBox())!;
  expect(boxes[0].x).toBeGreaterThan(hoursBox.x + hoursBox.width - 1);
  for (let i = 1; i < boxes.length; i++) {
    const gap = boxes[i].y - (boxes[i - 1].y + boxes[i - 1].height);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(24);
  }

  // hours: the 07:00 cell, then Work in the picker
  const hours = page.getByRole("region", { name: "Hours" });
  await hours.getByRole("button", { name: /^(07:00|7:00 AM)$/ }).click();
  await page.getByRole("button", { name: "Work", pressed: false, exact: true }).click();
  await expect(page.getByRole("button", { name: "Work", pressed: true, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(hours.getByRole("button", { name: /^(07:00|7:00 AM), Work$/ })).toBeVisible();

  // habit
  const habits = page.getByRole("region", { name: "Habits" });
  await habits.getByRole("button", { name: "Exercise" }).click();
  await expect(habits.getByRole("button", { name: "Exercise" })).toHaveAttribute("aria-pressed", "true");

  // expense
  const money = page.getByRole("region", { name: "Money" });
  await money.getByRole("button", { name: "Add transaction" }).click();
  await money.getByLabel("Amount").fill("12.50");
  await money.getByLabel("Note").fill("Lunch");
  await money.getByRole("button", { name: "Add", exact: true }).click();
  await expect(money.getByText("Expense · Lunch")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Day", level: 1 })).toBeVisible();
  await expect(page.getByRole("region", { name: "Hours" }).getByRole("button", { name: /^(07:00|7:00 AM), Work$/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Habits" }).getByRole("button", { name: "Exercise" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("region", { name: "Money" }).getByText("Expense · Lunch")).toBeVisible();
});
