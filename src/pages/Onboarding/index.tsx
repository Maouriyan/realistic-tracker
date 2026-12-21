import { useMemo, useState } from "react";
import { useAdapter } from "@/data/hooks";
import { guessDefaults, type LocaleDefaults } from "@/data/localeDefaults";
import { seedStarterSet } from "@/data/repo/setup";
import { STARTER_SETS, STARTER_SET_KEYS, type StarterSetKey } from "@/data/starterSets";
import { CATEGORY_PALETTE, CATEGORY_TEXT } from "@/data/palette";
import { runWrite } from "@/data/mutate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { APP_NAME } from "@/components/layout/nav";
import { RestoreDialog } from "@/components/backup/RestoreDialog";

const FALLBACK_CURRENCIES = [
  "AED", "AUD", "BRL", "CAD", "CHF", "CNY", "EUR", "GBP", "INR", "JPY", "MXN", "NZD", "SGD", "USD", "ZAR",
];

function currencyList(current: string): string[] {
  let list = FALLBACK_CURRENCIES;
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.(
      "currency",
    );
    if (supported?.length) list = supported;
  } catch {
    /* use fallback */
  }
  return list.includes(current) ? list : [current, ...list].sort();
}

function validLocale(l: string): boolean {
  try {
    return Intl.getCanonicalLocales(l.trim()).length === 1;
  } catch {
    return false;
  }
}

const selectClass =
  "h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

export default function OnboardingPage() {
  const adapter = useAdapter();
  const [step, setStep] = useState(0);
  const [setKey, setSetKey] = useState<StarterSetKey>("professional");
  const [prefs, setPrefs] = useState<LocaleDefaults>(() =>
    guessDefaults(typeof navigator !== "undefined" ? navigator.language : "en-US"),
  );
  const [localeText, setLocaleText] = useState(prefs.locale);
  const [busy, setBusy] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const currencies = useMemo(() => currencyList(prefs.currency), [prefs.currency]);
  const localeOk = validLocale(localeText);

  const update = (patch: Partial<LocaleDefaults>) => setPrefs((p) => ({ ...p, ...patch }));
  const onLocale = (text: string) => {
    setLocaleText(text);
    if (validLocale(text)) update({ locale: Intl.getCanonicalLocales(text.trim())[0] });
  };

  const finish = async () => {
    setBusy(true);
    await runWrite("your setup", () => seedStarterSet(adapter, setKey, prefs));
    setBusy(false);
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 p-6">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">
          {APP_NAME} · Step {step + 1} of 3
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {["Choose a starting point", "Currency, units and clock", "Before you start"][step]}
        </h1>
      </header>

      {step === 0 && (
        <div role="radiogroup" aria-label="Starter set" className="grid gap-3 sm:grid-cols-2">
          {STARTER_SET_KEYS.map((key) => {
            const set = STARTER_SETS[key];
            const checked = key === setKey;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={checked}
                onClick={() => setSetKey(key)}
                className={`rounded-lg border p-4 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  checked ? "border-primary ring-2 ring-primary" : "border-border"
                }`}
              >
                <div className="font-medium">{set.name}</div>
                <div className="mt-1 text-sm text-muted-foreground">{set.description}</div>
                <div className="mt-3 flex flex-wrap gap-1.5" aria-hidden="true">
                  {set.categories.slice(0, 6).map((c, i) => (
                    <span
                      key={c.label}
                      className="rounded-full px-2 py-0.5 text-xs"
                      style={{ background: CATEGORY_PALETTE[i % CATEGORY_PALETTE.length], color: CATEGORY_TEXT }}
                    >
                      {c.label}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {step === 1 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Currency">
            <select
              id="currency"
              aria-label="Currency"
              className={selectClass}
              value={prefs.currency}
              onChange={(e) => update({ currency: e.target.value })}
            >
              {currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Locale">
            <Input
              aria-label="Locale"
              value={localeText}
              onChange={(e) => onLocale(e.target.value)}
              aria-invalid={!localeOk}
              aria-describedby={localeOk ? undefined : "locale-error"}
            />
            {!localeOk && (
              <p id="locale-error" className="text-sm text-destructive">
                That isn't a valid locale. Try something like en-US or en-IN.
              </p>
            )}
          </Field>
          <Field label="Weight unit">
            <select
              aria-label="Weight unit"
              className={selectClass}
              value={prefs.weightUnit}
              onChange={(e) => update({ weightUnit: e.target.value as "kg" | "lb" })}
            >
              <option value="kg">Kilograms (kg)</option>
              <option value="lb">Pounds (lb)</option>
            </select>
          </Field>
          <Field label="Week starts on">
            <select
              aria-label="Week starts on"
              className={selectClass}
              value={prefs.weekStart}
              onChange={(e) => update({ weekStart: e.target.value as "mon" | "sun" })}
            >
              <option value="mon">Monday</option>
              <option value="sun">Sunday</option>
            </select>
          </Field>
          <Field label="Clock">
            <select
              aria-label="Clock"
              className={selectClass}
              value={prefs.clock}
              onChange={(e) => update({ clock: e.target.value as "12h" | "24h" })}
            >
              <option value="12h">12-hour</option>
              <option value="24h">24-hour</option>
            </select>
          </Field>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <p className="leading-relaxed">
            Your data stays in this browser on this device. Nothing is sent anywhere. Back it up now and then from
            Settings → Data. If you use the downloaded file, keep it in the same folder — some browsers tie your data to
            where the file lives.
          </p>
          <p className="leading-relaxed">
            The online app and the downloaded file keep separate data. Use a backup to move between them.
          </p>
          <Button variant="outline" onClick={() => setRestoreOpen(true)} disabled={busy}>
            Restore from a backup instead
          </Button>
        </div>
      )}
      <RestoreDialog open={restoreOpen} onOpenChange={setRestoreOpen} />

      <div className="mt-auto flex justify-between pt-4">
        <Button variant="ghost" onClick={() => setStep(step - 1)} disabled={step === 0 || busy}>
          Back
        </Button>
        {step < 2 ? (
          <Button onClick={() => setStep(step + 1)} disabled={step === 1 && !localeOk}>
            Next
          </Button>
        ) : (
          <Button onClick={finish} disabled={busy}>
            Start tracking
          </Button>
        )}
      </div>
    </main>
  );
}
