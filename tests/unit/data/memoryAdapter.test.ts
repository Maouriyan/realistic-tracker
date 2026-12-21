import { describe, it, expect } from "vitest";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { emptySnapshot } from "@/data/schema";
import { ValidationError } from "@/data/adapter";
import { runAdapterContract } from "./adapterContract";

runAdapterContract(async (options) => createMemoryAdapter(undefined, options));

describe("memory adapter", () => {
  it("validates the initial snapshot", () => {
    const snap = emptySnapshot();
    snap.moods = [{ id: "m", date: "2026-01-01", score: 9, createdAt: "x", updatedAt: "x" }];
    expect(() => createMemoryAdapter(snap)).toThrow(ValidationError);
  });

  it("requestPersistence resolves false", async () => {
    expect(await createMemoryAdapter().requestPersistence()).toBe(false);
  });
});
