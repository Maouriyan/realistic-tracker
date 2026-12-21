export type LocaleDefaults = {
  locale: string;
  currency: string;
  weightUnit: "kg" | "lb";
  weekStart: "mon" | "sun";
  clock: "12h" | "24h";
};

const EUROZONE = "AT BE CY EE FI FR DE GR IE IT LV LT LU MT NL PT SK SI ES HR".split(" ");

const CURRENCY_BY_REGION: Record<string, string> = {
  IN: "INR", US: "USD", GB: "GBP", CA: "CAD", AU: "AUD", NZ: "NZD", JP: "JPY",
  SG: "SGD", AE: "AED", ZA: "ZAR", BR: "BRL", MX: "MXN",
  ...Object.fromEntries(EUROZONE.map((r) => [r, "EUR"])),
};

const LB_REGIONS = new Set(["US", "LR", "MM"]);
const SUNDAY_REGIONS = new Set(["US", "CA", "JP", "BR", "IL"]);

type WeekInfoLocale = Intl.Locale & {
  getWeekInfo?: () => { firstDay: number };
  weekInfo?: { firstDay: number };
};

function canonical(locale: string): string {
  try {
    const c = Intl.getCanonicalLocales(locale);
    return c.length === 1 ? c[0] : "en-US";
  } catch {
    return "en-US";
  }
}

function regionOf(loc: Intl.Locale): string | undefined {
  try {
    return loc.region ?? loc.maximize().region;
  } catch {
    return loc.region;
  }
}

export function guessDefaults(locale: string): LocaleDefaults {
  const tag = canonical(locale);
  const loc = new Intl.Locale(tag) as WeekInfoLocale;
  const region = regionOf(loc) ?? "";

  let weekStart: "mon" | "sun" = SUNDAY_REGIONS.has(region) ? "sun" : "mon";
  try {
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info) weekStart = info.firstDay === 7 ? "sun" : "mon";
  } catch {
    /* keep the region-table fallback */
  }

  let clock: "12h" | "24h" = "24h";
  try {
    const cycle = new Intl.DateTimeFormat(tag, { hour: "numeric" }).resolvedOptions().hourCycle;
    clock = cycle === "h11" || cycle === "h12" ? "12h" : "24h";
  } catch {
    /* keep 24h */
  }

  return {
    locale: tag,
    currency: CURRENCY_BY_REGION[region] ?? "USD",
    weightUnit: LB_REGIONS.has(region) ? "lb" : "kg",
    weekStart,
    clock,
  };
}

/** The browser's language if Intl accepts it, else en-US. */
export function browserLocale(): string {
  const l = typeof navigator !== "undefined" ? navigator.language : "";
  try {
    return l && Intl.getCanonicalLocales(l).length === 1 ? l : "en-US";
  } catch {
    return "en-US";
  }
}
