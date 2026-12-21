import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openPage, PAGES, startSeeded } from "./helpers/seed";

test.use({ viewport: { width: 1280, height: 900 } });

for (const theme of ["light", "dark"] as const) {
  test(`no serious or critical accessibility violations in ${theme} mode`, async ({ page }) => {
    test.setTimeout(120_000);
    await startSeeded(page, theme);
    const found: string[] = [];
    for (const route of PAGES) {
      await openPage(page, route);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      for (const v of bad) {
        found.push(`${route}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(" ")).slice(0, 4).join(" | ")}`);
      }
    }
    expect(found, `violations in ${theme}`).toEqual([]);
  });
}
