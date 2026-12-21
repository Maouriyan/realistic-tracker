import { afterEach, describe, expect, it, vi } from "vitest";
import { balanceId, habitLogId, journalId, metricLogId, moodId, slotId, uuid } from "@/data/ids";

const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("ids", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uuid matches v4 regex", () => {
    expect(uuid()).toMatch(V4);
  });

  it("uuid works when crypto.randomUUID is undefined", () => {
    vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
    expect((globalThis.crypto as Crypto).randomUUID).toBeUndefined();
    const a = uuid();
    expect(a).toMatch(V4);
    expect(uuid()).not.toBe(a);
  });

  it("builds natural-key ids", () => {
    expect(slotId("2026-12-21", 7, 1, "c1")).toBe("ts:2026-12-21:7:1:c1");
    expect(habitLogId("2026-12-21", "h1")).toBe("hl:2026-12-21:h1");
    expect(moodId("2026-12-21")).toBe("mood:2026-12-21");
    expect(metricLogId("2026-12-21", "m1")).toBe("ml:2026-12-21:m1");
    expect(balanceId("2026-12-21")).toBe("bal:2026-12-21");
    expect(journalId("2026-12-21")).toBe("j:2026-12-21");
  });
});
