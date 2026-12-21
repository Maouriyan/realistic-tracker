import { expect, test } from "@playwright/test";

test("fresh context lands on welcome, finishes onboarding, and stays on the dashboard after reload", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/#\/welcome$/);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);

  await page.getByRole("radio", { name: /Student/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("heading", { name: "Currency, units and clock" })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "Start tracking" }).click();

  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // seeded data is really there: Student categories exist in storage
  const cats = await page.evaluate(async () => {
    const rt = (window as unknown as { __rt: { adapter: { list(t: string): Promise<{ label: string }[]> } } }).__rt;
    return (await rt.adapter.list("categories")).map((c) => c.label);
  });
  expect(cats).toContain("Study");

  await page.reload();
  await expect(page).toHaveURL(/#\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});
