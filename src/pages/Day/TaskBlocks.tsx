import { useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { useAdapter, useDerived, useFormatters } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import {
  addBlock, addTask, deleteBlock, deleteTask, restoreBlock, restoreTask, toggleTask, updateBlock, updateTask,
  type DeletedBlock,
} from "@/data/repo/day";
import type { Row } from "@/data/schema";
import type { DateStr } from "@/lib/dates";

const hm = (s: string): [number, number] => [Number(s.slice(0, 2)), Number(s.slice(3, 5))];

function BlockForm({
  initial, onSubmit, onCancel,
}: {
  initial?: Row<"taskBlocks">;
  onSubmit: (v: { title: string; start: string; end: string }) => Promise<unknown>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [start, setStart] = useState(initial?.start ?? "09:00");
  const [end, setEnd] = useState(initial?.end ?? "10:00");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = !title.trim() ? "Give the block a title" : end <= start ? "The block must end after it starts" : null;
    setError(problem);
    if (!problem && (await onSubmit({ title, start, end }))) onCancel();
  };
  return (
    <form onSubmit={submit} className="space-y-2 rounded-md border p-3" aria-label={initial ? "Edit block" : "Add block"}>
      <Input aria-label="Block title" className="h-10" placeholder="e.g. Deep work" value={title} onChange={(e) => setTitle(e.target.value)} />
      <div className="flex gap-2">
        <Input aria-label="Block start" type="time" className="h-10" value={start} onChange={(e) => setStart(e.target.value)} />
        <Input aria-label="Block end" type="time" className="h-10" value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" className="h-10">{initial ? "Save" : "Add"}</Button>
        <Button type="button" variant="ghost" className="h-10" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function Task({ task }: { task: Row<"dailyTasks"> }) {
  const a = useAdapter();
  const remove = () => {
    let row: Row<"dailyTasks"> | undefined;
    void runWrite("the task", async () => (row = await deleteTask(a, task.id)), {
      success: "Task deleted",
      undo: async () => void (row && (await restoreTask(a, row))),
    });
  };
  return (
    <li className="flex items-center gap-1">
      <span className="flex h-10 w-10 items-center justify-center">
        <Checkbox
          aria-label={`Done: ${task.text}`}
          checked={task.done}
          onCheckedChange={(v) => void runWrite("the task", () => toggleTask(a, task.id, v === true))}
        />
      </span>
      <Input
        aria-label={`Task: ${task.text}`}
        key={task.text}
        defaultValue={task.text}
        className={`h-10 border-transparent shadow-none ${task.done ? "text-muted-foreground line-through" : ""}`}
        onBlur={(e) => {
          const text = e.target.value.trim();
          if (!text) e.target.value = task.text;
          else if (text !== task.text) void runWrite("the task", () => updateTask(a, task.id, text));
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Delete task ${task.text}`} onClick={remove}>
        <Trash2 />
      </Button>
    </li>
  );
}

function Block({ block, tasks }: { block: Row<"taskBlocks">; tasks: Row<"dailyTasks">[] }) {
  const a = useAdapter();
  const fmt = useFormatters();
  const [editing, setEditing] = useState(false);
  const [newTask, setNewTask] = useState("");

  const remove = () => {
    let deleted: DeletedBlock | undefined;
    void runWrite("the block", async () => (deleted = await deleteBlock(a, block.id)), {
      success: "Block deleted",
      undo: async () => void (deleted && (await restoreBlock(a, deleted))),
    });
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTask.trim()) return;
    if (await runWrite("the task", () => addTask(a, block.id, newTask))) setNewTask("");
  };

  if (editing) {
    return (
      <BlockForm
        initial={block}
        onCancel={() => setEditing(false)}
        onSubmit={(v) => runWrite("the block", async () => (await updateBlock(a, block.id, v), true))}
      />
    );
  }
  return (
    <section aria-label={block.title} className="space-y-1 rounded-md border p-2">
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">
          {block.title}
          <span className="ml-2 font-normal text-muted-foreground">
            {fmt.time(...hm(block.start))}–{fmt.time(...hm(block.end))}
          </span>
        </h3>
        <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Edit block ${block.title}`} onClick={() => setEditing(true)}>
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon" className="h-10 w-10" aria-label={`Delete block ${block.title}`} onClick={remove}>
          <Trash2 />
        </Button>
      </div>
      <ul>{tasks.map((t) => <Task key={t.id} task={t} />)}</ul>
      <form onSubmit={add}>
        <Input
          aria-label={`Add a task to ${block.title}`}
          className="h-10"
          placeholder="Add a task"
          value={newTask}
          onChange={(e) => setNewTask(e.target.value)}
        />
      </form>
    </section>
  );
}

export function TaskBlocks({ date }: { date: DateStr }) {
  const a = useAdapter();
  const [adding, setAdding] = useState(false);
  const { data } = useDerived(["taskBlocks", "dailyTasks"], [date], async (ad) => {
    const blocks = await ad.list("taskBlocks", { eq: { date } });
    const tasks = (await Promise.all(blocks.map((b) => ad.list("dailyTasks", { eq: { blockId: b.id } })))).flat();
    return { blocks, tasks };
  });
  const blocks = [...(data?.blocks ?? [])].sort((x, y) => x.start.localeCompare(y.start) || x.sortOrder - y.sortOrder);
  const tasksOf = (id: string) =>
    (data?.tasks ?? []).filter((t) => t.blockId === id).sort((x, y) => x.sortOrder - y.sortOrder);

  return (
    <div className="space-y-3">
      {data && blocks.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">Plan your day in blocks, each with its own tasks.</p>
      )}
      {blocks.map((b) => <Block key={b.id} block={b} tasks={tasksOf(b.id)} />)}
      {adding ? (
        <BlockForm
          onCancel={() => setAdding(false)}
          onSubmit={(v) => runWrite("the block", () => addBlock(a, { date, ...v }))}
        />
      ) : (
        <Button variant="outline" className="h-10" onClick={() => setAdding(true)}>Add block</Button>
      )}
    </div>
  );
}
