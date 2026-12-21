/** How a locale writes numbers: its decimal mark, its grouping mark, and whether it groups the Indian way. */
export type NumberFormat = { decimal: string; group: string; indian: boolean };

/** The decimal mark and grouping of a locale (en-US when it is not a valid one). */
export function numberFormat(locale: string): NumberFormat {
  let parts: Intl.NumberFormatPart[];
  try {
    parts = new Intl.NumberFormat(locale, { numberingSystem: "latn" }).formatToParts(12345678.5);
  } catch {
    parts = new Intl.NumberFormat("en-US").formatToParts(12345678.5);
  }
  const ints = parts.filter((p) => p.type === "integer").map((p) => p.value.length);
  return {
    decimal: parts.find((p) => p.type === "decimal")?.value ?? ".",
    group: parts.find((p) => p.type === "group")?.value ?? ",",
    indian: ints.slice(1, -1).includes(2), // 1,23,45,678
  };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const CURRENCY = String.raw`(?:\p{Sc}|[A-Z]{3})`;
/** Direction marks Intl puts around numbers in some locales; never part of what was meant. */
const BIDI = /[\u200e\u200f\u061c]/g;

/**
 * Number text as a person types it: an optional currency symbol or 3-letter code at either end,
 * "-", U+2212 or "(...)" for negative, and the locale's grouping and decimal mark. Grouping must be
 * exact (1,234 or 12,34,567 in en-IN; never 12,34 in en-US), so a mark that could be either is
 * never guessed at. Null if the text is anything else.
 */
export function parseNumberText(raw: string, fmt: NumberFormat): number | null {
  let s = raw.replace(BIDI, "").trim();
  let negative = false;
  const paren = /^\((.*)\)$/s.exec(s);
  if (paren) {
    negative = true;
    s = paren[1].trim();
  }
  let signed = false;
  const sign = () => {
    const m = signed ? null : /^([-\u2212+])\s*/.exec(s);
    if (!m) return;
    signed = true;
    negative ||= m[1] !== "+";
    s = s.slice(m[0].length);
  };
  sign();
  s = s.replace(new RegExp(`^${CURRENCY}\\s*`, "u"), "");
  sign();
  s = s.replace(new RegExp(`\\s*${CURRENCY}$`, "u"), "").trim();
  const g = /^[\s\u00a0\u202f]$/.test(fmt.group) ? "[ \\u00a0\\u202f]" : escapeRe(fmt.group);
  const d = escapeRe(fmt.decimal);
  const int = `(?:\\d+|\\d{1,3}(?:${g}\\d{3})+${fmt.indian ? `|\\d{1,2}(?:${g}\\d{2})*${g}\\d{3}` : ""})`;
  if (!new RegExp(`^(?:${int}(?:${d}\\d+)?|${d}\\d+)$`).test(s)) return null;
  const n = Number(s.replace(new RegExp(g, "g"), "").replace(fmt.decimal, "."));
  return Number.isFinite(n) ? (negative && n ? -n : n) : null;
}

export type NumberParser = {
  /** Typed text → number; blank → null; anything that isn't a number in this locale → undefined. */
  parse(raw: string): number | null | undefined;
  /** A stored number as text the user can edit and `parse` reads back (no grouping, the locale's decimal mark). */
  toInput(n: number): string;
  /** A sample number written the way this locale types it, for error messages. */
  example: string;
};

/** The one number reader for typed input, driven by the settings locale. */
export function makeNumberParser(locale: string): NumberParser {
  const fmt = numberFormat(locale);
  let input: Intl.NumberFormat;
  try {
    input = new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 20, numberingSystem: "latn" });
  } catch {
    input = new Intl.NumberFormat("en-US", { useGrouping: false, maximumFractionDigits: 20 });
  }
  const toInput = (n: number) => input.format(n).replace(BIDI, "").replace("\u2212", "-");
  return {
    parse(raw) {
      if (raw.trim() === "") return null;
      return parseNumberText(raw, fmt) ?? undefined;
    },
    toInput,
    example: toInput(1234.5),
  };
}
