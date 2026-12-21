import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMemoryHistory } from "@tanstack/react-router";
import { App } from "@/App";
import type { StorageAdapter } from "@/data/adapter";
import { guessDefaults } from "@/data/localeDefaults";
import { createMemoryAdapter } from "@/data/memoryAdapter";
import { seedStarterSet } from "@/data/repo/setup";
import type { Row } from "@/data/schema";
import { setMood } from "@/data/repo/day";
import { addDays, toDateStr } from "@/lib/dates";

const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();

/** `persisted` is what the browser answers to navigator.storage.persist(). */
async function open(patch: Partial<Row<"settings">>, persisted = true, before?: (a: StorageAdapter) => Promise<void>) {
  const adapter = createMemoryAdapter();
  vi.spyOn(adapter, "requestPersistence").mockResolvedValue(persisted);
  await adapter.open();
  await seedStarterSet(adapter, "blank", guessDefaults("en-US"));
  await adapter.put("settings", { ...(await adapter.get("settings", "settings"))!, ...patch });
  await before?.(adapter);
  render(<App adapter={adapter} history={createMemoryHistory({ initialEntries: ["/dashboard"] })} />);
  await screen.findByRole("heading", { name: "Dashboard" });
  return adapter;
}
const banner = () => screen.queryByRole("status", { name: "Backup reminder" });

afterEach(() => {
  vi.restoreAllMocks();
  // jsdom has neither; the download test adds them
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

describe("BackupBanner", () => {
  it("shows after 7 days with no backup", async () => {
    await open({ lastBackupAt: null, firstUsedAt: daysAgo(8) });
    expect(await screen.findByRole("status", { name: "Backup reminder" })).toHaveTextContent("You haven't backed up yet");
  });

  it("is hidden in the first week with no backup", async () => {
    await open({ lastBackupAt: null, firstUsedAt: daysAgo(3) });
    expect(banner()).not.toBeInTheDocument();
  });

  it("hidden when snoozed", async () => {
    await open({ lastBackupAt: null, firstUsedAt: daysAgo(30), backupSnoozedUntil: inDays(2) });
    expect(banner()).not.toBeInTheDocument();
  });

  it("shows when last backup older than reminder days", async () => {
    await open({ lastBackupAt: daysAgo(10), backupReminderDays: 7 });
    expect(await screen.findByRole("status", { name: "Backup reminder" })).toBeInTheDocument();
  });

  it("is hidden when the last backup is within the reminder days", async () => {
    await open({ lastBackupAt: daysAgo(2), backupReminderDays: 7 });
    expect(banner()).not.toBeInTheDocument();
  });

  it("Later snoozes for 3 days", async () => {
    const adapter = await open({ lastBackupAt: daysAgo(10) });
    await userEvent.click(await screen.findByRole("button", { name: "Later" }));
    await waitFor(() => expect(banner()).not.toBeInTheDocument());
    const until = Date.parse((await adapter.get("settings", "settings"))!.backupSnoozedUntil!);
    expect(until - Date.now()).toBeGreaterThan(2.9 * DAY);
    expect(until - Date.now()).toBeLessThanOrEqual(3 * DAY);
  });

  describe("when the browser didn't grant persistent storage", () => {
    it("shows from day 1 with no backup, with a plain warning", async () => {
      await open({ lastBackupAt: null, firstUsedAt: daysAgo(1.2) }, false);
      expect(await screen.findByRole("status", { name: "Backup reminder" })).toHaveTextContent(
        "This browser may clear its storage. Keep a backup file.",
      );
    });

    it("is hidden on the first day while all data is from that day", async () => {
      await open({ lastBackupAt: null, firstUsedAt: daysAgo(0.1) }, false, (a) => setMood(a, toDateStr(new Date()), 3));
      await screen.findByRole("heading", { name: "Dashboard" });
      expect(banner()).not.toBeInTheDocument();
    });

    it("shows before a full day has passed once there is data after the onboarding day", async () => {
      const onboarded = new Date(Date.now() - 0.1 * DAY);
      await open({ lastBackupAt: null, firstUsedAt: onboarded.toISOString() }, false, (a) =>
        setMood(a, addDays(toDateStr(onboarded), 1), 3),
      );
      expect(await screen.findByRole("status", { name: "Backup reminder" })).toBeInTheDocument();
    });

    it("Later asks again in 3 days, until a backup is made", async () => {
      const adapter = await open({ lastBackupAt: null, firstUsedAt: daysAgo(2) }, false);
      await userEvent.click(await screen.findByRole("button", { name: "Later" }));
      await waitFor(() => expect(banner()).not.toBeInTheDocument());
      const until = Date.parse((await adapter.get("settings", "settings"))!.backupSnoozedUntil!);
      expect(until - Date.now()).toBeGreaterThan(2.9 * DAY);
      expect(until - Date.now()).toBeLessThanOrEqual(3 * DAY);
    });

    it("after a backup, follows the usual reminder days", async () => {
      await open({ lastBackupAt: daysAgo(2), backupReminderDays: 7, firstUsedAt: daysAgo(30) }, false);
      await screen.findByRole("heading", { name: "Dashboard" });
      expect(banner()).not.toBeInTheDocument();
    });
  });

  it("Back up now downloads a file and records the backup", async () => {
    const adapter: StorageAdapter = await open({ lastBackupAt: null, firstUsedAt: daysAgo(9) });
    const create = vi.fn(() => "blob:test");
    URL.createObjectURL = create;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await userEvent.click(await screen.findByRole("button", { name: "Back up now" }));
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect((await adapter.get("settings", "settings"))!.lastBackupAt).not.toBeNull();
    await waitFor(() => expect(banner()).not.toBeInTheDocument());
  });
});
