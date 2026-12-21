import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { exportWorkbook } from "@/backup/export";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { emptySnapshot } from "@/data/schema";

vi.mock("@/backup/parse", () => ({
  parseWorkbook: () => {
    throw new Error("parser bug");
  },
}));

describe("prepareRestore when the parser throws", () => {
  it("lets the error through instead of calling a real backup 'not a backup'", async () => {
    const { prepareRestore } = await import("@/backup/restore");
    const a = createMemoryAdapter();
    await a.open();
    const bytes = XLSX.write(exportWorkbook(emptySnapshot()), { type: "array", bookType: "xlsx" }) as ArrayBuffer;
    await expect(prepareRestore(a, new File([bytes], "b.xlsx"), "replace")).rejects.toThrow("parser bug");
  });
});
