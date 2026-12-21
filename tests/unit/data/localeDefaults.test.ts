import { afterEach, describe, expect, it } from "vitest";
import { guessDefaults } from "@/data/localeDefaults";

describe("guessDefaults", () => {
  it("en-IN → INR, kg", () => {
    expect(guessDefaults("en-IN")).toMatchObject({ currency: "INR", weightUnit: "kg" });
  });
  it("en-US → USD, lb, sun, 12h", () => {
    expect(guessDefaults("en-US")).toMatchObject({ currency: "USD", weightUnit: "lb", weekStart: "sun", clock: "12h" });
  });
  it("de-DE → EUR, kg, mon, 24h", () => {
    expect(guessDefaults("de-DE")).toMatchObject({ currency: "EUR", weightUnit: "kg", weekStart: "mon", clock: "24h" });
  });
  it("invalid locale falls back to en-US", () => {
    expect(guessDefaults("not a locale").locale).toBe("en-US");
  });

  describe("getWeekInfo missing", () => {
    const proto = Intl.Locale.prototype as unknown as Record<string, unknown>;
    const saved = {
      getWeekInfo: Object.getOwnPropertyDescriptor(proto, "getWeekInfo"),
      weekInfo: Object.getOwnPropertyDescriptor(proto, "weekInfo"),
    };
    afterEach(() => {
      for (const [k, d] of Object.entries(saved)) {
        if (d) Object.defineProperty(proto, k, d);
        else delete proto[k];
      }
    });
    it("falls back to the region table", () => {
      Object.defineProperty(proto, "getWeekInfo", { value: undefined, configurable: true });
      Object.defineProperty(proto, "weekInfo", { value: undefined, configurable: true });
      expect(guessDefaults("en-US").weekStart).toBe("sun");
      expect(guessDefaults("en-GB").weekStart).toBe("mon");
      expect(guessDefaults("ja-JP").weekStart).toBe("sun");
    });
    it("uses weekInfo when getWeekInfo is absent; Saturday start maps to mon", () => {
      Object.defineProperty(proto, "getWeekInfo", { value: undefined, configurable: true });
      Object.defineProperty(proto, "weekInfo", { get: () => ({ firstDay: 6 }), configurable: true });
      expect(guessDefaults("en-US").weekStart).toBe("mon");
    });
  });
});
