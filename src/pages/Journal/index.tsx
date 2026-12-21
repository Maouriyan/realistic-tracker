import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/common/EmptyState";
import { useFormatters, useRows } from "@/data/hooks";

const PREVIEW = 200;

export default function JournalPage() {
  const fmt = useFormatters();
  const { data, isLoading } = useRows("journal");
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const all = data.filter((j) => j.text.trim() !== "").sort((x, y) => y.date.localeCompare(x.date));
  const shown = needle ? all.filter((j) => j.text.toLowerCase().includes(needle)) : all;

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Journal</h1>
      <Input type="search" aria-label="Search journal" className="h-10" placeholder="Search entries" value={q} onChange={(e) => setQ(e.target.value)} />
      {isLoading ? null : all.length === 0 ? (
        <EmptyState>No journal entries yet. Write one on the Day page.</EmptyState>
      ) : shown.length === 0 ? (
        <EmptyState>No entries match “{q.trim()}”.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {shown.map((j) => (
            <li key={j.id}>
              <Link to="/day" search={{ date: j.date }} className="block rounded-lg border bg-card p-3 text-card-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <h2 className="text-sm font-medium">{fmt.weekday(j.date)}, {fmt.date(j.date, "long")}</h2>
                <p className="whitespace-pre-line text-sm text-muted-foreground">
                  {j.text.length > PREVIEW ? `${j.text.slice(0, PREVIEW).trimEnd()}…` : j.text}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
