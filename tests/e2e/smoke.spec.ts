import { expect, test } from "@playwright/test";

test("app loads over hash routing and a fresh profile is sent to the welcome screen", async ({ page }) => {
  await page.goto("/#/dashboard");
  await expect(page.getByRole("heading", { name: "Choose a starting point" })).toBeVisible();
});
