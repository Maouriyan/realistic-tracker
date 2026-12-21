import { useEffect, useState } from "react";
import { NativeSelect } from "@/components/common/NativeSelect";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAdapter, useFormatters, useNumberParser, useSettings } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import { updateSettings, type SettingsPatch } from "@/data/repo/setup";
import { THEMES } from "@/data/schema";

function currencies(current: string): string[] {
  const list = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("currency") : [];
  return list.includes(current) ? list : [current, ...list];
}

const validLocale = (l: string) => {
  try {
    return Intl.getCanonicalLocales(l).length === 1;
  } catch {
    return false;
  }
};

const THEME_NAMES = { light: "Light", dark: "Dark", system: "Match my device" };

export function Preferences() {
  const adapter = useAdapter();
  const settings = useSettings();
  const fmt = useFormatters();
  const num = useNumberParser();
  const [localeError, setLocaleError] = useState<string | null>(null);
  const [daysError, setDaysError] = useState<string | null>(null);
  const [locale, setLocale] = useState(settings?.locale ?? "");
  useEffect(() => setLocale(settings?.locale ?? ""), [settings?.locale]);

  if (!settings) return null;
  const save = (patch: SettingsPatch) => void runWrite("your preferences", () => updateSettings(adapter, patch));

  const choice = <K extends keyof SettingsPatch>(
    id: string, label: string, key: K, options: { value: string; label: string }[],
  ) => (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <NativeSelect
        id={id} value={String(settings[key as keyof typeof settings])}
        onChange={(e) => save({ [key]: e.target.value } as SettingsPatch)}
      >
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </NativeSelect>
    </div>
  );

  return (
    <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
      <div className="space-y-1.5 sm:col-span-2">
        <Label htmlFor="pref-name">App name</Label>
        <Input
          id="pref-name" key={settings.appName} defaultValue={settings.appName}
          onBlur={(e) => {
            const next = e.currentTarget.value.trim();
            if (next === "") e.currentTarget.value = settings.appName;
            else if (next !== settings.appName) save({ appName: next });
          }}
        />
      </div>

      {choice("pref-currency", "Currency", "currency", currencies(settings.currency).map((c) => ({ value: c, label: c })))}
      <div className="space-y-1.5">
        <Label htmlFor="pref-locale">Language and region</Label>
        <Input
          id="pref-locale" value={locale} aria-invalid={localeError !== null}
          aria-describedby={localeError ? "pref-locale-error" : undefined}
          onChange={(e) => { setLocale(e.target.value); setLocaleError(null); }}
          onBlur={() => {
            const next = locale.trim();
            if (next === settings.locale) return;
            if (!validLocale(next)) setLocaleError("That isn't a valid locale. Try something like en-US or en-IN.");
            else save({ locale: Intl.getCanonicalLocales(next)[0] });
          }}
        />
        {localeError && <p id="pref-locale-error" role="alert" className="text-sm text-destructive">{localeError}</p>}
      </div>
      <p className="text-sm text-muted-foreground sm:col-span-2">
        Example: <span data-testid="money-example">{fmt.money(1234.5)}</span>
      </p>

      {choice("pref-weight", "Weight unit", "weightUnit", [{ value: "kg", label: "Kilograms (kg)" }, { value: "lb", label: "Pounds (lb)" }])}
      {choice("pref-week", "Week starts on", "weekStart", [{ value: "mon", label: "Monday" }, { value: "sun", label: "Sunday" }])}
      {choice("pref-clock", "Clock", "clock", [{ value: "12h", label: "12-hour" }, { value: "24h", label: "24-hour" }])}
      {choice("pref-theme", "Theme", "theme", THEMES.map((t) => ({ value: t, label: THEME_NAMES[t] })))}

      <div className="space-y-1.5">
        <Label htmlFor="pref-backup">Remind me to back up every (days)</Label>
        <Input
          id="pref-backup" type="text" inputMode="numeric" className="w-28"
          aria-invalid={daysError ? true : undefined} aria-describedby={daysError ? "pref-backup-error" : undefined}
          key={settings.backupReminderDays} defaultValue={num.toInput(settings.backupReminderDays)}
          onBlur={(e) => {
            const n = num.parse(e.currentTarget.value);
            if (typeof n !== "number" || !Number.isInteger(n) || n < 1) return setDaysError("Enter a whole number of days, 1 or more");
            setDaysError(null);
            if (n !== settings.backupReminderDays) save({ backupReminderDays: n });
          }}
        />
        {daysError && <p id="pref-backup-error" role="alert" className="text-sm text-destructive">{daysError}</p>}
      </div>
    </div>
  );
}
