/**
 * Which build this is, and the few things that differ for the Claude artifact build
 * (src/artifact/): where data lives, and how files are saved. Everything else is the same app.
 * VITE_TARGET is a build-time constant, so the web builds drop the artifact branches.
 */
export const IS_ARTIFACT = import.meta.env.VITE_TARGET === "artifact";

export type SaveOutcome = "saved" | "declined";
export type FileSaver = (blob: Blob, filename: string) => Promise<SaveOutcome>;

let fileSaver: FileSaver | null = null;

/** The artifact build saves files through Claude's downloads capability instead of a link click. */
export function setFileSaver(saver: FileSaver | null): void {
  fileSaver = saver;
}

export function getFileSaver(): FileSaver | null {
  return fileSaver;
}

/** Words that name where the data is: the web app keeps it in the browser, the artifact in Claude. */
export const COPY = IS_ARTIFACT
  ? {
      here: "this tracker",
      privacy:
        "Saved privately in your own Claude account. Only you can see it. The person who made this tracker can't. " +
        "It's there on every device where you open this page in Claude. Back it up now and then from Settings → Data.",
      privacyMore: "A backup file also moves your data to the web app or the Excel template, and back.",
      backupDue: "It's been a while since your last backup. A backup file is your own copy, outside Claude.",
      backupNever: "You haven't backed up yet. A backup file is your own copy, outside Claude.",
    }
  : {
      here: "this browser",
      privacy:
        "Your data stays in this browser on this device. Nothing is sent anywhere. Back it up now and then from " +
        "Settings → Data. If you use the downloaded file, keep it in the same folder — some browsers tie your data to " +
        "where the file lives.",
      privacyMore: "The online app and the downloaded file keep separate data. Use a backup to move between them.",
      backupDue: "It's been a while since your last backup. Your data lives only in this browser.",
      backupNever: "You haven't backed up yet. Your data lives only in this browser.",
    };
