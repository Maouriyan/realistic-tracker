export type StarterSetKey = "professional" | "student" | "freelancer" | "parent" | "blank";

/** Metric unit that is replaced by the chosen weight unit at seed time. */
export const WEIGHT_UNIT = "$weight";

export type StarterSet = {
  name: string;
  description: string;
  categories: { label: string; countsAsSleep?: boolean }[];
  habits: { label: string; kind: "build" | "avoid"; target?: number; unit?: string }[];
  metrics: { label: string; unit: string; decimals: number }[];
  moneyCategories: { label: string; kind: "expense" | "income" }[];
  weeklyGroups: string[];
};

const labels = (...l: string[]) => l.map((label) => ({ label }));

const BASE_CATEGORIES: StarterSet["categories"] = [
  { label: "Sleep", countsAsSleep: true },
  ...labels("Work", "Exercise", "Family", "Friends", "Food", "Chores", "Rest", "Getting ready", "Commute/Travel"),
];

const HABITS: StarterSet["habits"] = [
  { label: "Exercise", kind: "build" },
  { label: "Meditate", kind: "build" },
  { label: "Drink water", kind: "build", target: 8, unit: "glasses" },
  { label: "Read", kind: "build" },
  { label: "Junk food", kind: "avoid" },
];

const METRICS: StarterSet["metrics"] = [
  { label: "Weight", unit: WEIGHT_UNIT, decimals: 1 },
  { label: "Steps", unit: "steps", decimals: 0 },
];

const MONEY: StarterSet["moneyCategories"] = [
  ...["Groceries", "Eating out", "Transport", "Rent/Bills", "Shopping", "Health", "Entertainment", "Other"].map(
    (label) => ({ label, kind: "expense" as const }),
  ),
  ...["Salary", "Other income"].map((label) => ({ label, kind: "income" as const })),
];

const full = (
  name: string,
  description: string,
  extra: string[],
  weeklyGroups: string[],
): StarterSet => ({
  name,
  description,
  categories: [...BASE_CATEGORIES, ...labels(...extra)],
  habits: HABITS,
  metrics: METRICS,
  moneyCategories: MONEY,
  weeklyGroups,
});

export const STARTER_SETS: Record<StarterSetKey, StarterSet> = {
  professional: full(
    "Working professional",
    "Deep work, meetings and learning alongside the rest of your day.",
    ["Deep work", "Meetings", "Learning", "Hobbies", "Partner"],
    ["Big tasks", "Small tasks", "Admin", "Personal"],
  ),
  student: full(
    "Student",
    "Classes, study time and assignments.",
    ["Classes", "Study", "Assignments", "Hobbies"],
    ["Assignments", "Exams", "Reading", "Personal"],
  ),
  freelancer: full(
    "Freelancer / side-hustler",
    "Client work, side projects and the admin that comes with them.",
    ["Client work", "Side project", "Admin/Sales", "Learning"],
    ["Client work", "Side project", "Admin", "Personal"],
  ),
  parent: full(
    "Parent",
    "Kids, school runs and some time for you.",
    ["Kids", "School run", "Partner", "Me time"],
    ["Family", "Home", "Errands", "Personal"],
  ),
  blank: {
    name: "Blank",
    description: "Sleep, weight, money categories and a Tasks group. Add everything else yourself.",
    categories: [{ label: "Sleep", countsAsSleep: true }],
    habits: [],
    metrics: [METRICS[0]],
    moneyCategories: MONEY,
    weeklyGroups: ["Tasks"],
  },
};

export const STARTER_SET_KEYS = Object.keys(STARTER_SETS) as StarterSetKey[];
