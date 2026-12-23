import type { FileSaver } from "@/lib/platform";

/** The parts of Claude's `downloads` capability that saving a file uses. */
export interface Downloads {
  save(request: { filename: string; data: Blob }): Promise<{ status: string }>;
}

const MESSAGES: Record<string, string> = {
  rate_limited: "Another save is waiting for your answer. Finish that one, then try again.",
  host_unavailable: "This Claude app can't save files. Open the tracker in Claude in a browser or on a computer to save it.",
  too_large: "The file is too large to save here.",
};

/** Saves files through the viewer's Claude save prompt. A "no" there is not an error. */
export function artifactSaver(getDownloads: () => Promise<Downloads | null>): FileSaver {
  return async (blob, filename) => {
    const downloads = await getDownloads();
    if (!downloads) {
      throw new Error("Saving files isn't available in this view. Open the tracker in Claude in a browser or on a computer to save it.");
    }
    try {
      await downloads.save({ filename, data: blob });
      return "saved";
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code === "declined") return "declined";
      throw new Error(typeof code === "string" && MESSAGES[code] ? MESSAGES[code] : "The file couldn't be saved. Try again in a moment.", { cause: err });
    }
  };
}
