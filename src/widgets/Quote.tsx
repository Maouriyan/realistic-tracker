import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toDateStr } from "@/lib/dates";
import { quoteForDay } from "@/quotes";

export function Quote() {
  const [skip, setSkip] = useState(0);
  const quote = quoteForDay(toDateStr(new Date()), skip);
  return (
    <figure className="flex h-full flex-col justify-between gap-2">
      <blockquote className="text-sm italic">“{quote.text}”</blockquote>
      <figcaption className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>— {quote.author}</span>
        <Button variant="ghost" size="sm" className="h-10" aria-label="Next quote" onClick={() => setSkip((s) => s + 1)}>
          <RefreshCw /> Next
        </Button>
      </figcaption>
    </figure>
  );
}
