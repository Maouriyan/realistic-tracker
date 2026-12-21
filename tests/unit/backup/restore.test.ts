import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { exportWorkbook } from "@/backup/export";
import { prepareRestore, resetEverything } from "@/backup/restore";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { guessDefaults } from "@/data/localeDefaults";
import { setMood } from "@/data/repo/day";
import { createItem, seedStarterSet } from "@/data/repo/setup";
import { TABLES, type Snapshot } from "@/data/schema";

async function seeded() {
  const a = createMemoryAdapter();
  await a.open();
  await seedStarterSet(a, "student", guessDefaults("en-US"));
  await setMood(a, "2026-12-01", 4);
  return a;
}

const toBytes = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
const fileOf = (bytes: BlobPart, name = "backup.xlsx") => new File([bytes], name);
const backupOf = async (a: Awaited<ReturnType<typeof seeded>>, edit?: (s: Snapshot) => Snapshot) => {
  const snap = await a.snapshot();
  return fileOf(toBytes(exportWorkbook(edit ? edit(snap) : snap)));
};

describe("prepareRestore", () => {
  it("invalid file returns errors and writes nothing", async () => {
    const source = await seeded();
    const wb = exportWorkbook(await source.snapshot());
    wb.Sheets["Daily"]["B2"] = { t: "n", v: 7 }; // mood 7 is out of range
    const target = await seeded();
    const replaceAll = vi.spyOn(target, "replaceAll");
    const plan = await prepareRestore(target, fileOf(toBytes(wb)), "replace");
    expect(plan.ok).toBe(false);
    if (plan.ok) return;
    expect(plan.errors[0]).toMatchObject({ sheet: "Daily", row: 2, column: "Mood" });
    expect(replaceAll).not.toHaveBeenCalled();
  });

  it("non-xlsx file returns \"This isn't a Realistic Tracker backup (.xlsx)\"", async () => {
    const a = await seeded();
    const replaceAll = vi.spyOn(a, "replaceAll");
    for (const f of [fileOf("a,b\n1,2", "data.csv"), fileOf("not a zip", "backup.xlsx")]) {
      const plan = await prepareRestore(a, f, "replace");
      expect(plan).toEqual({
        ok: false,
        errors: [expect.objectContaining({ message: "This isn't a Realistic Tracker backup (.xlsx)" })],
      });
    }
    expect(replaceAll).not.toHaveBeenCalled();
  });

  it("an xlsx that is not a backup is refused the same way", async () => {
    const a = await seeded();
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["x"]]), "Sheet1");
    const plan = await prepareRestore(a, fileOf(toBytes(wb)), "replace");
    expect(plan.ok).toBe(false);
  });

  it("replace mode keeps onboarded true", async () => {
    const source = await seeded();
    const file = await backupOf(source, (s) => ({ ...s, settings: s.settings.map((x) => ({ ...x, onboarded: false })) }));
    const target = createMemoryAdapter();
    await target.open();
    const plan = await prepareRestore(target, file, "replace");
    if (!plan.ok) throw new Error(JSON.stringify(plan.errors));
    await plan.apply();
    expect((await target.get("settings", "settings"))?.onboarded).toBe(true);
  });

  it("a restore passes validation in both modes: rows keep their own stamps, or the file's exportedAt", async () => {
    const source = await seeded();
    const snap = await source.snapshot();
    const exportedAt = new Date("2026-12-22T10:00:00.000Z");
    const file = fileOf(toBytes(exportWorkbook(snap, exportedAt)));
    for (const mode of ["replace", "merge"] as const) {
      const target = mode === "replace" ? await seeded() : createMemoryAdapter();
      await target.open();
      const plan = await prepareRestore(target, file, mode);
      if (!plan.ok) throw new Error(JSON.stringify(plan.errors));
      await plan.apply(); // the memory adapter validates every row
      const after = await target.snapshot();
      for (const t of TABLES) {
        for (const r of after[t] as { createdAt: string; updatedAt: string }[]) {
          expect(r.createdAt).not.toBe("");
          expect(r.updatedAt).not.toBe("");
        }
      }
      // setup rows carry their own updatedAt; grid rows (moods) have none in the file and take exportedAt
      expect((await target.list("habits")).map((h) => h.updatedAt).sort()).toEqual(snap.habits.map((h) => h.updatedAt).sort());
      expect((await target.list("moods")).map((m) => m.updatedAt)).toEqual([exportedAt.toISOString()]);
    }
  });

  it("merge keeps current-only data and adds the backup's", async () => {
    const source = await seeded();
    const file = await backupOf(source);
    const target = await seeded();
    await createItem(target, "habits", { label: "Only here", kind: "build", target: 1, unit: null });
    await setMood(target, "2026-12-02", 2);
    const plan = await prepareRestore(target, file, "merge");
    if (!plan.ok) throw new Error(JSON.stringify(plan.errors));
    expect(plan.summary.moods.added + plan.summary.moods.updated + plan.summary.moods.unchanged).toBe(1);
    await plan.apply();
    expect((await target.list("habits")).map((h) => h.label)).toContain("Only here");
    expect((await target.list("moods")).map((m) => m.date).sort()).toEqual(["2026-12-01", "2026-12-02"]);
  });

  it("a merge that would give two habits the same label is refused and writes nothing", async () => {
    const target = await seeded();
    const [first, second] = await target.list("habits");
    // the backup renames the first habit to the second one's label; on its own it has no clash
    const snap = await target.snapshot();
    const file = fileOf(toBytes(exportWorkbook({
      ...snap,
      habits: [{ ...first, label: second.label, updatedAt: "2099-01-01T00:00:00.000Z" }],
      habitLogs: [],
    })));
    const replaceAll = vi.spyOn(target, "replaceAll");
    const plan = await prepareRestore(target, file, "merge");
    expect(plan.ok).toBe(false);
    if (!plan.ok) {
      expect(plan.errors[0].message).toBe(
        `Merging would give two habits called “${second.label}”. Rename one in the backup or here, then try again.`,
      );
    }
    expect(replaceAll).not.toHaveBeenCalled();
  });

  it("resetEverything empties every table", async () => {
    const a = await seeded();
    await resetEverything(a);
    const snap = await a.snapshot();
    for (const t of TABLES) expect(snap[t]).toEqual([]);
  });
});
