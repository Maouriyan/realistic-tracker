import { useEffect, useState } from "react";
import { toDateStr, type DateStr } from "@/lib/dates";

/**
 * Today's local date, kept current: it changes at local midnight, and is re-read whenever the tab
 * becomes visible or the window gets focus (timers don't run while a device sleeps).
 */
export function useToday(): DateStr {
  const [today, setToday] = useState<DateStr>(() => toDateStr(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      setToday(toDateStr(new Date()));
      clearTimeout(timer);
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(refresh, nextMidnight.getTime() - now.getTime() + 50);
    };
    const onVisible = () => {
      if (document.visibilityState !== "hidden") refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return today;
}
