import { expect, test } from "@playwright/test";

test("dashboard placeholder loads over hash routing", async ({ page }) => {
  await page.goto("/#/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
