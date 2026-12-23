#!/usr/bin/env python3
"""Builds the Realistic Tracker Excel template: excel/realistic-tracker-template.xlsx.

The data sheets are the web app's backup format (docs/backup-format.md, src/backup/layout.ts), so
Settings -> Data -> Restore in the app imports a filled-in template. Rules this script keeps:

- Data sheets hold plain values only, never formulas: the app reads cached cell values, and a
  formula written here has none. Every formula lives on Dashboard or the hidden Lists sheet.
- Sheet names, sheet order and header text match layout.ts exactly. tests/unit/excel/template.test.ts
  checks this against the app's own code, so a change to layout.ts that this file misses fails the tests.
- Formulas avoid dynamic arrays, LET, LAMBDA, XLOOKUP and FILTER (Excel 2016 and LibreOffice), use
  bounded ranges, and conditional formats refer only to their own sheet (Google Sheets).

It writes two files: the blank template, and realistic-tracker-example.xlsx, the same workbook filled
with two weeks of made-up data (1 to 14 January 2027, Today pinned to the 14th) so people can see every
Dashboard section working. Both have an Examples sheet of explained rows, which the app ignores.

Usage:
    excel/.venv/bin/python excel/build_template.py               # writes both files
    excel/.venv/bin/python excel/build_template.py --sample OUT  # a copy with a few edge-case rows, for
                                                                  # checking the Dashboard; don't commit it
"""

from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import math
import pathlib
import re
import zipfile

from openpyxl import Workbook
from openpyxl.chart import BarChart, Reference
from openpyxl.comments import Comment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as col
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "excel" / "realistic-tracker-template.xlsx"
EXAMPLE_OUT = ROOT / "excel" / "realistic-tracker-example.xlsx"
APP_VERSION = json.loads((ROOT / "package.json").read_text())["version"]
SCHEMA_VERSION = 1
YEAR = 2027

# ---------------------------------------------------------------------------------------------
# The backup layout (a copy of src/backup/layout.ts; the unit test compares the two)
# ---------------------------------------------------------------------------------------------

HALF_HOURS = [f"{h:02d}:{m}" for h in range(24) for m in ("00", "30")]
JOINER = " + "  # LABEL_JOINER: several time categories in one half-hour cell

SHEETS: list[tuple[str, list[str]]] = [
    ("Preferences", ["Key", "Value"]),
    ("Setup", ["Type", "Label", "Color", "Kind", "Target", "Unit", "Decimals", "Monthly budget",
               "Counts as sleep", "Archived", "Order", "Created", "id", "updatedAt"]),
    ("Accounts", ["Name", "Kind", "Balance", "Archived", "Order", "id", "updatedAt"]),
    ("Hours", ["Date", *HALF_HOURS]),
    ("Habits", ["Date"]),  # + one column per habit
    ("Daily", ["Date", "Mood", "Balance"]),  # + one column per metric
    ("Transactions", ["Date", "Type", "Amount", "Category", "Account", "To account", "Get back", "Note",
                      "Import hash", "Import batch", "id", "updatedAt"]),
    ("Owed to me", ["Date", "Who", "Kind", "Reason", "Amount", "Due date", "From account", "Settled",
                    "Archived", "Expense id", "id", "updatedAt"]),
    ("Owed payments", ["Date", "Owed id", "Who", "Amount", "Into account", "Note", "id"]),
    ("Account history", ["When", "Account", "Action", "Balance", "Previous balance", "id"]),
    ("Tasks", ["Date", "Block", "Start", "End", "Task", "Done", "Order", "Block order", "Block id", "id"]),
    ("Weekly tasks", ["Week start", "Group", "Task", "Done", "Order", "id", "updatedAt"]),
    ("Journal", ["Date", "Text"]),
    ("Import rules", ["Source", "Keyword", "Target", "Order", "id"]),
    ("_meta", ["Key", "Value"]),
]

# ---------------------------------------------------------------------------------------------
# Starter content: the "Working professional" set (src/data/starterSets.ts), the app's default
# ---------------------------------------------------------------------------------------------

PALETTE = [  # CATEGORY_PALETTE in src/data/palette.ts; the app colours item i with PALETTE[i % 16]
    "#fecaca", "#fed7aa", "#fde68a", "#d9f99d", "#bbf7d0", "#a7f3d0", "#99f6e4", "#a5f3fc",
    "#bae6fd", "#bfdbfe", "#c7d2fe", "#ddd6fe", "#e9d5ff", "#f5d0fe", "#fbcfe8", "#e5e7eb",
]
TIME_CATEGORIES = [("Sleep", True)] + [(label, False) for label in (
    "Work", "Exercise", "Family", "Friends", "Food", "Chores", "Rest", "Getting ready", "Commute/Travel",
    "Deep work", "Meetings", "Learning", "Hobbies", "Partner")]
HABITS = [("Exercise", "build", 1, None), ("Meditate", "build", 1, None), ("Drink water", "build", 8, "glasses"),
          ("Read", "build", 1, None), ("Junk food", "avoid", 1, None)]
WEIGHT_UNIT = "lb"  # the en-US default, matching the Preferences below
METRICS = [("Weight", WEIGHT_UNIT, 1), ("Steps", "steps", 0)]
MONEY = [(label, "expense") for label in (
    "Groceries", "Eating out", "Transport", "Rent/Bills", "Shopping", "Health", "Entertainment", "Other")] + [
    ("Salary", "income"), ("Other income", "income")]
WEEKLY_GROUPS = ["Big tasks", "Small tasks", "Admin", "Personal"]

PREFERENCES = [  # every settings field except id, in the order the app exports them
    ("appName", "Realistic Tracker"), ("currency", "USD"), ("locale", "en-US"), ("weightUnit", WEIGHT_UNIT),
    ("weekStart", "sun"), ("clock", "12h"), ("theme", "system"), ("backupReminderDays", 7),
    ("lastBackupAt", None), ("onboarded", "Yes"), ("schemaVersion", SCHEMA_VERSION), ("firstUsedAt", None),
    ("backupSnoozedUntil", None), ("createdAt", None), ("updatedAt", None),
]
PREFERENCE_CHOICES = {"weightUnit": "kg,lb", "weekStart": "mon,sun", "clock": "12h,24h", "theme": "light,dark,system"}


def habit_headers(labels: list[str]) -> list[str]:
    """habitHeaders / uniqueHeaders in layout.ts: a repeat (ignoring case) gets " (2)", " (3)", ..."""
    seen = {"date"}
    out = []
    for h in labels:
        cand, n = h, 2
        while cand.lower() in seen:
            cand, n = f"{h} ({n})", n + 1
        seen.add(cand.lower())
        out.append(cand)
    return out


def metric_headers(metrics: list[tuple[str, str, int]]) -> list[str]:
    wanted = [f"{label} ({unit})" if unit else label for label, unit, _ in metrics]
    seen = {"date", "mood", "balance"}
    out = []
    for h in wanted:
        cand, n = h, 2
        while cand.lower() in seen:
            cand, n = f"{h} ({n})", n + 1
        seen.add(cand.lower())
        out.append(cand)
    return out


HABIT_COLUMNS = habit_headers([h[0] for h in HABITS])
METRIC_COLUMNS = metric_headers(METRICS)


def header_of(name: str) -> list[str]:
    cols = dict(SHEETS)[name]
    if name == "Habits":
        return cols + HABIT_COLUMNS
    if name == "Daily":
        return cols + METRIC_COLUMNS
    return cols


# ---------------------------------------------------------------------------------------------
# Bounds. Formulas read these rows; Start here tells people about them.
# ---------------------------------------------------------------------------------------------

DAY_LAST = 2000      # Hours, Habits, Daily: rows 2..2000 (about five years of days)
TX_LAST = 5000       # Transactions
SETUP_LAST = 301     # Setup: 300 items
ACC_LAST = 101       # Accounts: 100
OWED_LAST = 1001     # Owed to me and Owed payments: 1000 each
N_TIME = 30          # time categories shown on the Dashboard and in the Hours dropdown
N_MONEY = 30         # money categories in the dropdown
N_BUDGET = 20        # expense categories on the Dashboard
N_HABITS = 15        # build habits on the Dashboard
N_GROUPS = 20        # weekly groups in the dropdown
N_ACCOUNTS = 15      # accounts on the Dashboard and in the dropdowns
STREAK_DAYS = 90     # how far back a streak is counted
MOOD_DAYS = 14

# ---------------------------------------------------------------------------------------------
# Look
# ---------------------------------------------------------------------------------------------

FONT = "Arial"
INK = "1F2937"
SOFT_INK = "4B5563"
MUTED_INK = "9CA3AF"
HEADER_FILL = "E6EDF5"
MUTED_FILL = "F3F4F6"
LINE = "CBD5E1"
ACCENT = "2F6F73"


def fill(hex6: str) -> PatternFill:
    hex6 = hex6.lstrip("#").upper()
    return PatternFill(fill_type="solid", start_color=hex6, end_color=hex6)


def font(size=10, bold=False, color=INK, italic=False) -> Font:
    return Font(name=FONT, size=size, bold=bold, color=color, italic=italic)


BOTTOM = Border(bottom=Side(style="thin", color=LINE))
DATE_FMT = "yyyy-mm-dd"
MONEY_FMT = "#,##0.00"
HOURS_FMT = '0.0" h"'

DATE_COLS = {"Date", "Due date", "Settled", "Week start"}
AMOUNT_COLS = {"Amount", "Balance", "Previous balance", "Monthly budget"}
YES_COLS = {"Archived", "Counts as sleep", "Get back", "Done"}
TEXT_COLS = {"Start", "End", "Created", "updatedAt", "When", "id", "Owed id", "Expense id", "Block id",
             "Import hash", "Import batch", "Color"}
MUTED_COLS = {"id", "updatedAt", "Import hash", "Import batch", "Expense id", "Block id"}
WIDTHS = {"Note": 32, "Reason": 28, "Task": 36, "Text": 80, "Label": 20, "Who": 16, "Block": 18, "Keyword": 20,
          "Target": 10, "Value": 26, "Key": 22, "Type": 16, "Name": 20, "Category": 16, "Account": 16,
          "To account": 16, "From account": 16, "Into account": 16, "Group": 16, "When": 26, "Created": 26,
          "updatedAt": 26, "id": 14, "Import hash": 14, "Import batch": 14}

# ---------------------------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------------------------


def q(sheet: str) -> str:
    """A sheet name as a formula reference."""
    return f"'{sheet}'" if not sheet.isalnum() else sheet


def rng(sheet: str, c: str, first: int, last: int) -> str:
    return f"{q(sheet)}!${c}${first}:${c}${last}"


def is_yes(ref: str) -> str:
    """The parser's yes: yes, y, true, x, ✓ (any case), 1 or a TRUE cell. `&""` turns a TRUE cell into
    "TRUE" (or "1") and a number into text, so one text comparison covers every form."""
    t = f'TRIM({ref}&"")'
    return f'OR({t}="yes",{t}="y",{t}="x",{t}="true",{t}="✓",{t}="1")'


def label_in_cell(label: str, cell: str) -> str:
    """TRUE when `label` is one of the " + "-joined labels in `cell`, ignoring case and outer spaces.
    Padding both with the joiner stops "Work" matching "Deep work" or "Workout"; FIND has no wildcards."""
    return f'ISNUMBER(FIND(UPPER("{JOINER}"&{label}&"{JOINER}"),UPPER("{JOINER}"&TRIM({cell})&"{JOINER}")))'


def write_header(ws, headers: list[str]) -> None:
    for i, h in enumerate(headers, start=1):
        c = ws.cell(row=1, column=i, value=h)
        muted = h in MUTED_COLS
        c.font = font(bold=True, color=MUTED_INK if muted else INK)
        c.fill = fill(MUTED_FILL if muted else HEADER_FILL)
        c.border = BOTTOM
        c.alignment = Alignment(vertical="center", horizontal="center" if ws.title == "Hours" and i > 1 else "left")
        if muted:
            c.comment = note("Leave blank. The app fills this in; it only matters for rows copied from an app backup.")
    ws.row_dimensions[1].height = 20


def note(text: str, width=240, height=90) -> Comment:
    c = Comment(text, "Realistic Tracker")
    c.width, c.height = width, height
    return c


def prompt(ws, cell: str, title: str, text: str) -> None:
    """An input message that shows when the header cell is selected."""
    assert len(title) <= 32 and len(text) <= 255, (title, len(text))
    dv = DataValidation(showInputMessage=True, promptTitle=title, prompt=text, allow_blank=True)
    dv.add(cell)
    ws.add_data_validation(dv)


def choices(ws, cells: str, source: str, *, strict=True, title: str | None = None, message: str | None = None) -> None:
    """A dropdown. `source` is a comma list ("a,b") or a range ("Lists!$A$1:$A$9")."""
    formula = source if "!" in source else f'"{source}"'
    dv = DataValidation(type="list", formula1=formula, allow_blank=True, showDropDown=False)
    if strict is None:
        dv.showErrorMessage = False
    else:
        dv.showErrorMessage = True
        dv.errorStyle = "stop" if strict else "warning"
        dv.errorTitle = title or "Pick from the list"
        dv.error = message or "Please pick one of the choices in the list."
    dv.add(cells)
    ws.add_data_validation(dv)


# ---------------------------------------------------------------------------------------------
# Data sheets
# ---------------------------------------------------------------------------------------------


def style_columns(ws, headers: list[str], last_row: int) -> None:
    for i, h in enumerate(headers, start=1):
        letter = col(i)
        dim = ws.column_dimensions[letter]
        dim.width = 12 if h in DATE_COLS else WIDTHS.get(h, 13)
        dim.font = font(color=MUTED_INK if h in MUTED_COLS else INK)
        if h in DATE_COLS:
            dim.number_format = DATE_FMT
        elif h in AMOUNT_COLS:
            dim.number_format = MONEY_FMT
        elif h in TEXT_COLS:
            dim.number_format = "@"
        if h in YES_COLS:
            choices(ws, f"{letter}2:{letter}{last_row}", "Yes", title="Yes or blank",
                    message="Type Yes, or leave the cell blank for no.")


def date_row_formats(ws, last_row: int) -> None:
    """Weekends in a soft grey and today in pale yellow, on the Date column only."""
    area = f"A2:A{last_row}"
    ws.conditional_formatting.add(area, FormulaRule(formula=["$A2=TODAY()"], fill=fill("FEF3C7"),
                                                    font=Font(bold=True, color=INK), stopIfTrue=True))
    ws.conditional_formatting.add(area, FormulaRule(formula=["AND(ISNUMBER($A2),WEEKDAY($A2,2)>5)"], fill=fill("EEF1F5")))


def prefill_days(ws) -> None:
    day = dt.date(YEAR, 1, 1)
    r = 2
    while day.year == YEAR:
        c = ws.cell(row=r, column=1, value=day)
        c.number_format = DATE_FMT
        day += dt.timedelta(days=1)
        r += 1


def build_data_sheets(wb: Workbook) -> dict:
    sheets = {}
    for name, _ in SHEETS:
        ws = wb.create_sheet(name)
        sheets[name] = ws
        headers = header_of(name)
        write_header(ws, headers)
        ws.sheet_properties.tabColor = "F3F4F6" if name == "_meta" else "E5E7EB"
        ws.freeze_panes = "B2" if name in ("Hours", "Habits", "Daily") else "A2"
        last = {"Transactions": TX_LAST, "Setup": SETUP_LAST, "Accounts": ACC_LAST}.get(name, DAY_LAST)
        if name in ("Owed to me", "Owed payments"):
            last = OWED_LAST
        style_columns(ws, headers, last)
    return sheets


LISTS = "Lists"


def fill_preferences(ws) -> None:
    for r, (key, value) in enumerate(PREFERENCES, start=2):
        ws.cell(row=r, column=1, value=key)
        ws.cell(row=r, column=2, value=value)
        if key in PREFERENCE_CHOICES:
            choices(ws, f"B{r}", PREFERENCE_CHOICES[key])
        if key in ("lastBackupAt", "firstUsedAt", "backupSnoozedUntil", "createdAt", "updatedAt"):
            ws.cell(row=r, column=1).font = font(color=MUTED_INK)
    ws.column_dimensions["A"].width = 22
    ws.column_dimensions["B"].width = 24
    ws.column_dimensions["B"].number_format = "@"
    for r in range(2, len(PREFERENCES) + 2):  # numbers stay numbers
        if isinstance(ws.cell(row=r, column=2).value, int):
            ws.cell(row=r, column=2).number_format = "0"
    prompt(ws, "A1", "Preferences", "One setting per row. Change only the Value. currency is a 3-letter code "
           "such as USD, EUR, GBP or INR; locale (such as en-US, en-GB) decides how the app reads dates typed as text.")


def fill_setup(ws) -> None:
    rows = []
    for i, (label, sleep) in enumerate(TIME_CATEGORIES):
        rows.append(["Time category", label, PALETTE[i % 16], None, None, None, None, None, "Yes" if sleep else None, None, i])
    for i, (label, kind, target, unit) in enumerate(HABITS):
        rows.append(["Habit", label, None, kind, target, unit, None, None, None, None, i])
    for i, (label, unit, decimals) in enumerate(METRICS):
        rows.append(["Metric", label, None, None, None, unit, decimals, None, None, None, i])
    for i, (label, kind) in enumerate(MONEY):
        rows.append(["Money category", label, PALETTE[i % 16], kind, None, None, None, None, None, None, i])
    for i, label in enumerate(WEEKLY_GROUPS):
        rows.append(["Weekly group", label, PALETTE[i % 16], None, None, None, None, None, None, None, i])
    for r, values in enumerate(rows, start=2):
        for c, v in enumerate(values, start=1):
            cell = ws.cell(row=r, column=c, value=v)
            if c == 3 and v:
                cell.fill = fill(v)
    choices(ws, f"A2:A{SETUP_LAST}", "Time category,Habit,Metric,Money category,Weekly group")
    choices(ws, f"D2:D{SETUP_LAST}", "build,avoid,expense,income", title="Kind",
            message="Habits: build or avoid. Money categories: expense or income. Leave blank for the other types.")
    dv = DataValidation(type="whole", operator="greaterThanOrEqual", formula1="1", allow_blank=True,
                        showErrorMessage=True, errorTitle="Target", error="Target is a whole number, 1 or more.")
    dv.add(f"E2:E{SETUP_LAST}")
    ws.add_data_validation(dv)
    prompt(ws, "A1", "Type", "Time category, Habit, Metric (a number you log, like Weight), Money category or Weekly group.")
    prompt(ws, "B1", "Label", "The name you see. Hours, Habits, Transactions and Weekly tasks use these exact labels. "
           "A time category's label can't contain \" + \".")
    prompt(ws, "C1", "Color", "A colour code such as #fecaca. Used by the app. In Hours, only the starter categories "
           "are coloured (see Start here).")
    prompt(ws, "I1", "Counts as sleep", "Yes for time categories that count towards Sleep last night.")
    prompt(ws, "H1", "Monthly budget", "Optional, for expense categories. The Dashboard compares this month's spending with it.")
    prompt(ws, "L1", "Created", "Leave blank. The app fills it in on import.")
    ws.column_dimensions["C"].width = 11


def fill_meta(ws) -> None:
    ws.cell(row=2, column=1, value="schemaVersion")
    ws.cell(row=2, column=2, value=SCHEMA_VERSION)
    ws.cell(row=3, column=1, value="appVersion")
    ws.cell(row=3, column=2, value=APP_VERSION)
    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 18
    prompt(ws, "A1", "Leave this sheet alone", "The app uses this sheet to recognise the file. Don't change or delete it.")


def setup_hours(ws) -> None:
    prefill_days(ws)
    ws.column_dimensions["A"].width = 12
    for i in range(2, 50):
        d = ws.column_dimensions[col(i)]
        d.width = 6.6
        d.font = font(size=8)
        d.alignment = Alignment(horizontal="center", vertical="center")
    area = f"B2:AW{DAY_LAST}"
    choices(ws, area, f"{LISTS}!$G$5:$G${4 + N_TIME}", strict=None)
    # One fill per starter category; for a cell with several, the first in Setup order wins.
    for label, colour in [(lbl, PALETTE[i % 16]) for i, (lbl, _) in enumerate(TIME_CATEGORIES)]:
        ws.conditional_formatting.add(area, FormulaRule(formula=[label_in_cell(f'"{label}"', "B2")],
                                                        fill=fill(colour), stopIfTrue=True))
    date_row_formats(ws, DAY_LAST)
    prompt(ws, "A1", "Hours: one row per day", "Every day of 2027 is ready. In each half-hour, pick what you did. "
           "Two at once? Type both joined by \" + \", such as Food + Family. Leave a cell blank if you don't know.")
    prompt(ws, "B1", "Half-hours", "Each column is the half-hour starting at that time: 09:30 is 09:30 to 10:00.")


def setup_habits(ws) -> None:
    prefill_days(ws)
    for i in range(2, len(HABIT_COLUMNS) + 2):
        ws.column_dimensions[col(i)].width = max(12, len(HABIT_COLUMNS[i - 2]) + 3)
        ws.column_dimensions[col(i)].alignment = Alignment(horizontal="center")
    dv = DataValidation(type="whole", operator="greaterThanOrEqual", formula1="0", allow_blank=True,
                        showErrorMessage=False)
    dv.add(f"B2:{col(len(HABIT_COLUMNS) + 1)}{DAY_LAST}")
    ws.add_data_validation(dv)
    date_row_formats(ws, DAY_LAST)
    prompt(ws, "A1", "Habits", "One column per habit (the labels in Setup). Type 1 (or Yes) on the days you did it. "
           "For a counted habit type how many, such as 8 for Drink water. Junk food is one to avoid: type 1 on a day you had it.")


def setup_daily(ws) -> None:
    prefill_days(ws)
    ws.column_dimensions["B"].number_format = "0"
    ws.column_dimensions["B"].alignment = Alignment(horizontal="center")
    ws.column_dimensions["C"].width = 13
    for i, h in enumerate(METRIC_COLUMNS, start=4):
        ws.column_dimensions[col(i)].width = max(13, len(h) + 3)
        ws.column_dimensions[col(i)].number_format = "0.0" if METRICS[i - 4][2] == 1 else "0" if METRICS[i - 4][2] == 0 else "General"
    dv = DataValidation(type="whole", operator="between", formula1="1", formula2="5", allow_blank=True,
                        showErrorMessage=True, errorTitle="Mood", error="Mood is a whole number from 1 (low) to 5 (great).",
                        showInputMessage=False)
    dv.add(f"B2:B{DAY_LAST}")
    ws.add_data_validation(dv)
    date_row_formats(ws, DAY_LAST)
    prompt(ws, "B1", "Mood", "1 (low) to 5 (great).")
    prompt(ws, "C1", "Balance", "Optional: a running balance for the day, as a number.")
    prompt(ws, "D1", "Your numbers", "One column per Metric in Setup, headed Label (unit). Type the number, such as 152.4.")


def setup_transactions(ws) -> None:
    choices(ws, f"B2:B{TX_LAST}", "expense,income,transfer")
    choices(ws, f"D2:D{TX_LAST}", f"{LISTS}!$I$5:$I${4 + N_MONEY}", strict=False, title="New category?",
            message="That isn't a money category in Setup yet. Click Yes to keep it (the app will create it), or add it to Setup.")
    for letter in ("E", "F"):
        choices(ws, f"{letter}2:{letter}{TX_LAST}", f"{LISTS}!$P$5:$P${4 + N_ACCOUNTS}", strict=False, title="New account?",
                message="That isn't in Accounts yet. Click Yes to keep it (the app will create it), or add it to Accounts first.")
    prompt(ws, "A1", "Date", "The day of the transaction, such as 2027-01-15.")
    prompt(ws, "B1", "Type", "expense, income or transfer (money moved between two of your accounts).")
    prompt(ws, "C1", "Amount", "A positive number, without a currency sign.")
    prompt(ws, "D1", "Category", "A money category from Setup. Leave blank for transfers.")
    prompt(ws, "E1", "Account", "Optional: which account it came from (an Account name). For a transfer, the account it left.")
    prompt(ws, "F1", "To account", "Transfers only: the account the money went into.")
    prompt(ws, "G1", "Get back", "Yes if someone will pay you back for this expense. It then doesn't count as your spending.")


def setup_accounts(ws) -> None:
    choices(ws, f"B2:B{ACC_LAST}", "bank,cash,savings,credit_card")
    prompt(ws, "A1", "Accounts", "Optional. Add your bank accounts, cash or cards, with today's balance. "
           "Transactions and Owed to me can then pick them.")
    prompt(ws, "C1", "Balance", "The current balance as a number. For a credit card, what you owe.")


def setup_owed(ws, pay) -> None:
    choices(ws, f"C2:C{OWED_LAST}", "lent,reimbursement,other")
    choices(ws, f"G2:G{OWED_LAST}", f"{LISTS}!$P$5:$P${4 + N_ACCOUNTS}", strict=False, title="New account?",
            message="That isn't in Accounts yet. Click Yes to keep it (the app will create it).")
    prompt(ws, "A1", "Owed to me", "Money someone owes you: the date, who, how much. Fill in Settled (a date) once it's all paid back.")
    prompt(ws, "C1", "Kind", "lent, reimbursement or other.")
    prompt(ws, "H1", "Settled", "The day it was fully paid back. Blank while some is still owed.")
    prompt(ws, "K1", "id", "Leave blank, unless the same person owes you twice: then give each row a short id of "
           "your own (such as loan1) and use it as Owed id on Owed payments.")
    choices(pay, f"E2:E{OWED_LAST}", f"{LISTS}!$P$5:$P${4 + N_ACCOUNTS}", strict=False, title="New account?",
            message="That isn't in Accounts yet. Click Yes to keep it (the app will create it).")
    prompt(pay, "B1", "Owed id", "Leave blank: the payment is matched to the Owed to me row by Who. If that person "
           "owes you more than once, type the id you gave the row there.")
    prompt(pay, "C1", "Who", "The person paying you back, spelled as on Owed to me.")


def setup_other(sheets) -> None:
    hist = sheets["Account history"]
    choices(hist, "C2:C2000", "created,updated,reconciled,transaction,merge,import adjustment")
    prompt(hist, "A1", "Account history", "Written by the app. You can leave this sheet empty.")
    tasks = sheets["Tasks"]
    prompt(tasks, "A1", "Tasks", "Your daily plan: a time block (Block, Start, End) and a task in it. Start and End are "
           "24-hour times typed as text, such as 09:30.")
    weekly = sheets["Weekly tasks"]
    choices(weekly, "B2:B2000", f"{LISTS}!$O$5:$O${4 + N_GROUPS}", strict=False, title="New group?",
            message="That isn't a Weekly group in Setup yet. Click Yes to keep it (the app will create it).")
    prompt(weekly, "A1", "Week start", "The first day of the week (a Sunday, or a Monday if you set weekStart to mon).")
    rules = sheets["Import rules"]
    choices(rules, "A2:A2000", "calendar,bank")
    prompt(rules, "A1", "Import rules", "Used by the app's calendar and bank imports. You can leave this sheet empty.")
    journal = sheets["Journal"]
    journal.column_dimensions["B"].alignment = Alignment(wrap_text=True, vertical="top")
    prompt(journal, "A1", "Journal", "One row per day: the date and whatever you want to remember.")


# ---------------------------------------------------------------------------------------------
# Lists: hidden helper sheet with every lookup the Dashboard and the dropdowns need
# ---------------------------------------------------------------------------------------------
# Row 1 a note, row 3 column titles, row 4 parameters, data from row 5.
# A..F:  running numbers over the Setup rows (row 4+i reads Setup row 1+i) and the Accounts rows.
# G..Q:  the k-th active item of each list (row 4+k).
# S..Y:  hours per time category on each day of the shown week.
# AA:    sleep: one row per half-hour from 18:00 yesterday to 17:30 today.
# AC..AE: mood for the last 14 days.
# AG:    outstanding per Owed to me row.
# AI..DT: habit done (1/0) per build habit, today and the days before it.
# FB..GY: copies of the Hours rows for the week, yesterday and today.

HC_DATE, HC_ROW, HC_FIRST = "FB", "FC", 160  # copies of Hours rows: FD..GY
SEQ = {"tc": "A", "mc": "B", "mce": "C", "hb": "D", "wg": "E", "ac": "F"}
TODAY = "Dashboard!$C$4"
WEEK_START = "Dashboard!$C$5"


def build_lists(wb: Workbook) -> None:
    ws = wb.create_sheet(LISTS)
    ws.sheet_state = "hidden"
    ws["A1"] = "Helper sheet for the Dashboard and the dropdowns. Nothing here is imported by the app. Please don't edit it."
    ws["A1"].font = font(bold=True)
    titles = {
        "A": "#time", "B": "#money", "C": "#expense", "D": "#build habit", "E": "#group", "F": "#account",
        "G": "Time category", "H": "Sleep?", "I": "Money category", "J": "Expense category", "K": "Budget",
        "L": "Build habit", "M": "Target", "N": "Habits column", "O": "Weekly group", "P": "Account", "Q": "Balance",
        "Z": "Half-hour", "AA": "Asleep (1/0)", "AC": "Mood day", "AD": "Daily row", "AE": "Mood", "AG": "Owed outstanding",
    }
    for c, t in titles.items():
        ws[f"{c}3"] = t
        ws[f"{c}3"].font = font(bold=True)

    setup = lambda c, r: f"Setup!${c}{r}"  # noqa: E731
    first, last = 5, 4 + (SETUP_LAST - 1)
    for i in range(1, SETUP_LAST):
        r, s = 4 + i, 1 + i
        typ, label, kind, archived = setup("A", s), setup("B", s), setup("D", s), setup("J", s)
        active = f'TRIM({label})<>"",NOT({is_yes(archived)})'
        conds = {
            "tc": f'{typ}="Time category"',
            "mc": f'{typ}="Money category"',
            "mce": f'{typ}="Money category",OR({kind}="",{kind}="expense")',
            "hb": f'{typ}="Habit",OR({kind}="",{kind}="build")',
            "wg": f'{typ}="Weekly group"',
        }
        for key, cond in conds.items():
            c = SEQ[key]
            ws[f"{c}{r}"] = f'=IF(AND({cond},{active}),MAX({c}$4:{c}{r - 1})+1,"")'
    for i in range(1, ACC_LAST):
        r, a = 4 + i, 1 + i
        c = SEQ["ac"]
        ws[f"{c}{r}"] = f'=IF(AND(TRIM(Accounts!$A{a})<>"",NOT({is_yes(f"Accounts!$D{a}")})),MAX({c}$4:{c}{r - 1})+1,"")'

    def pos(seq: str, k: int, n_rows: int) -> str:
        return f"MATCH({k},${seq}${first}:${seq}${4 + n_rows},0)"

    def pick(seq: str, k: int, sheet: str, c: str, n_rows: int, last_row: int) -> str:
        return f"INDEX({rng(sheet, c, 2, last_row)},{pos(seq, k, n_rows)})"

    n_setup = SETUP_LAST - 1
    for k in range(1, N_TIME + 1):
        r = 4 + k
        ws[f"G{r}"] = f'=IFERROR(TRIM({pick("A", k, "Setup", "B", n_setup, SETUP_LAST)}),"")'
        sleep = pick("A", k, "Setup", "I", n_setup, SETUP_LAST)
        ws[f"H{r}"] = f'=IF(G{r}="",0,IF({is_yes(sleep)},1,0))'
    for k in range(1, N_MONEY + 1):
        ws[f"I{4 + k}"] = f'=IFERROR(TRIM({pick("B", k, "Setup", "B", n_setup, SETUP_LAST)}),"")'
    for k in range(1, N_BUDGET + 1):
        r = 4 + k
        ws[f"J{r}"] = f'=IFERROR(TRIM({pick("C", k, "Setup", "B", n_setup, SETUP_LAST)}),"")'
        budget = pick("C", k, "Setup", "H", n_setup, SETUP_LAST)
        ws[f"K{r}"] = f'=IF(J{r}="","",IF(ISNUMBER({budget}),{budget},""))'
    for k in range(1, N_HABITS + 1):
        r = 4 + k
        ws[f"L{r}"] = f'=IFERROR(TRIM({pick("D", k, "Setup", "B", n_setup, SETUP_LAST)}),"")'
        target = pick("D", k, "Setup", "E", n_setup, SETUP_LAST)
        ws[f"M{r}"] = f'=IF(L{r}="","",IFERROR(MAX(1,N({target})),1))'
        ws[f"N{r}"] = f'=IF(L{r}="",0,IFERROR(MATCH(L{r},Habits!$A$1:$BZ$1,0),0))'
    for k in range(1, N_GROUPS + 1):
        ws[f"O{4 + k}"] = f'=IFERROR(TRIM({pick("E", k, "Setup", "B", n_setup, SETUP_LAST)}),"")'
    for k in range(1, N_ACCOUNTS + 1):
        r = 4 + k
        ws[f"P{r}"] = f'=IFERROR(TRIM({pick("F", k, "Accounts", "A", ACC_LAST - 1, ACC_LAST)}),"")'
        bal = pick("F", k, "Accounts", "C", ACC_LAST - 1, ACC_LAST)
        ws[f"Q{r}"] = f'=IF(P{r}="","",IFERROR(N({bal}),0))'

    # ---- copies of the Hours rows the Dashboard needs: the 7 days of the week, yesterday, today ----
    # (scalar INDEX per cell, so nothing depends on whole-row INDEX(range, r, 0) in array context)
    hours_dates = rng("Hours", "A", 2, DAY_LAST)
    grid = f"Hours!$B$2:$AW${DAY_LAST}"
    ws[f"{HC_DATE}3"], ws[f"{HC_ROW}3"] = "Hours day", "Hours row"
    for d in range(9):
        r = 5 + d
        ws[f"{HC_DATE}{r}"] = f"={WEEK_START}+{d}" if d < 7 else f"={TODAY}-1" if d == 7 else f"={TODAY}"
        ws[f"{HC_DATE}{r}"].number_format = DATE_FMT
        ws[f"{HC_ROW}{r}"] = f"=IFERROR(MATCH({HC_DATE}{r},{hours_dates},0),0)"
        for slot in range(48):
            ws.cell(row=r, column=HC_FIRST + slot, value=f'=IF(${HC_ROW}{r}=0,"",INDEX({grid},${HC_ROW}{r},{slot + 1})&"")')
    for slot in range(48):
        ws.cell(row=3, column=HC_FIRST + slot, value=HALF_HOURS[slot])

    def copy_row(d: int) -> str:
        return f"${col(HC_FIRST)}${5 + d}:${col(HC_FIRST + 47)}${5 + d}"

    def copy_cell(d: int, slot: int) -> str:
        return f"${col(HC_FIRST + slot)}${5 + d}"

    # ---- hours per category on each day of the shown week (S..Y) ----
    for j in range(7):
        c = col(19 + j)  # S..Y
        ws[f"{c}3"] = f"={HC_DATE}{5 + j}"
        ws[f"{c}3"].number_format = "ddd d mmm"
        for k in range(1, N_TIME + 1):
            r = 4 + k
            ws[f"{c}{r}"] = f'=IF($G{r}="",0,SUMPRODUCT(--{label_in_cell(f"$G{r}", copy_row(j))})/2)'
    # ---- sleep last night: 18:00 yesterday to 18:00 today, each half-hour counted once ----
    labels, sleepy = f"$G$5:$G${4 + N_TIME}", f"$H$5:$H${4 + N_TIME}"
    for s_ in range(48):
        r = 5 + s_
        day, slot = (7, 36 + s_) if s_ < 12 else (8, s_ - 12)
        cell = copy_cell(day, slot)
        ws[f"Z{r}"] = HALF_HOURS[slot]
        ws[f"AA{r}"] = f'=IF({cell}="",0,IF(SUMPRODUCT(({sleepy}=1)*{label_in_cell(labels, cell)})>0,1,0))'
    ws["AB3"] = "Logged today (h)"
    ws["AB5"] = f'=SUMPRODUCT(--(TRIM({copy_row(8)})<>""))/2'
    # ---- mood, last 14 days (oldest first) ----
    daily_dates = rng("Daily", "A", 2, DAY_LAST)
    for i in range(MOOD_DAYS):
        r = 5 + i
        ws[f"AC{r}"] = f"={TODAY}-{MOOD_DAYS - 1 - i}"
        ws[f"AC{r}"].number_format = DATE_FMT
        ws[f"AD{r}"] = f"=IFERROR(MATCH(AC{r},{daily_dates},0),0)"
        mood = f"INDEX({rng('Daily', 'B', 2, DAY_LAST)},AD{r})"
        ws[f"AE{r}"] = f'=IF(AD{r}=0,"",IF(ISNUMBER({mood}),{mood},""))'
    # ---- owed to me: what's still outstanding on each open row ----
    owed, pay = "Owed to me", "Owed payments"
    pay_amt, pay_id, pay_who = rng(pay, "D", 2, OWED_LAST), rng(pay, "B", 2, OWED_LAST), rng(pay, "C", 2, OWED_LAST)
    for i in range(1, OWED_LAST):
        r, o = 4 + i, 1 + i
        who, amt, settled, arch, oid = (f"{q(owed)}!${c}{o}" for c in ("B", "E", "H", "I", "K"))
        by_id = f'IF(TRIM({oid})="",0,SUMIFS({pay_amt},{pay_id},TRIM({oid})))'
        by_who = f'SUMPRODUCT(--(TRIM({pay_who})=TRIM({who})),--(TRIM({pay_id})=""),{pay_amt})'
        ws[f"AG{r}"] = (f'=IF(OR(TRIM({who})="",NOT(ISNUMBER({amt})),{settled}<>"",{is_yes(arch)}),0,'
                        f'MAX(0,{amt}-{by_id}-{by_who}))')
    # ---- habits: done (1) or not (0), per build habit, today (offset 0) and earlier days ----
    habit_dates = rng("Habits", "A", 2, DAY_LAST)
    hgrid = f"Habits!$A$2:$BZ${DAY_LAST}"
    for j in range(STREAK_DAYS):
        c = col(35 + j)  # AI..
        ws[f"{c}3"] = j
        ws[f"{c}4"] = f"=IFERROR(MATCH({TODAY}-{c}$3,{habit_dates},0),0)"
        for k in range(1, N_HABITS + 1):
            r = 4 + k
            v = f"INDEX({hgrid},{c}$4,$N{r})"
            ws[f"{c}{r}"] = (f'=IF(OR($N{r}=0,{c}$4=0),0,IF(ISNUMBER({v}),IF({v}>=$M{r},1,0),'
                             f'IF(AND($M{r}<=1,{is_yes(v)}),1,0)))')
    ws["AH3"] = "days back →"
    ws.column_dimensions["A"].width = 8


# ---------------------------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------------------------

D_TIME, D_MONEY, D_HABIT = "B", "F", "K"
STREAK_FIRST, STREAK_LAST = col(35), col(35 + STREAK_DAYS - 1)


def kpi(ws, cell_label: str, cell_value: str, label: str, formula: str, fmt: str) -> None:
    ws[cell_label] = label
    ws[cell_label].font = font(size=9, color=SOFT_INK)
    ws[cell_value] = formula
    ws[cell_value].font = font(size=16, bold=True, color=ACCENT)
    ws[cell_value].number_format = fmt
    ws[cell_value].alignment = Alignment(horizontal="left")


def table_head(ws, row: int, cells: dict[str, str], title_cell: str, title: str) -> None:
    ws[title_cell] = title
    ws[title_cell].font = font(size=12, bold=True)
    for c, text in cells.items():
        ws[f"{c}{row}"] = text
        ws[f"{c}{row}"].font = font(bold=True, color=SOFT_INK, size=9)
        ws[f"{c}{row}"].fill = fill(HEADER_FILL)
        ws[f"{c}{row}"].border = BOTTOM


def build_dashboard(ws) -> None:
    ws.sheet_properties.tabColor = "BFDBFE"
    ws.sheet_view.showGridLines = False
    for c, w in {"A": 2, "B": 18, "C": 14, "D": 14, "E": 3, "F": 16, "G": 11, "H": 11, "I": 22, "J": 3,
                 "K": 16, "L": 11, "M": 11, "N": 3}.items():
        ws.column_dimensions[c].width = w
    ws["B1"] = "Dashboard"
    ws["B1"].font = font(size=18, bold=True)
    ws["B2"] = ("Worked out from your other sheets; nothing to type here except the date. Type any date over Today "
                "to look back, and type =TODAY() to go back to today.")
    ws["B2"].font = font(size=9, color=SOFT_INK, italic=True)

    pref = lambda key: (f'IFERROR(INDEX(Preferences!$B$2:$B$50,MATCH("{key}",Preferences!$A$2:$A$50,0)),"")')  # noqa: E731
    ws["B4"], ws["B5"], ws["B6"] = "Today", "This week", "This month"
    for c in ("B4", "B5", "B6"):
        ws[c].font = font(bold=True)
    ws["C4"] = "=TODAY()"
    ws["C4"].fill = fill("FEF3C7")
    ws["C4"].font = font(bold=True)
    ws["C5"] = f'=C4-WEEKDAY(C4,IF(LOWER({pref("weekStart")})="mon",2,1))+1'
    ws["D5"] = "=C5+6"
    ws["C6"] = "=DATE(YEAR(C4),MONTH(C4),1)"
    ws["D6"] = "=DATE(YEAR(C4),MONTH(C4)+1,0)"
    for c in ("C4", "C5", "D5", "C6", "D6"):
        ws[c].number_format = "ddd d mmm yyyy"
        ws[c].alignment = Alignment(horizontal="left")
    ws["F4"] = f'="Money in "&IF({pref("currency")}="","your currency",{pref("currency")})'
    ws["F4"].font = font(size=9, color=SOFT_INK)

    # ---- KPIs ----
    tx = "Transactions"
    t_date, t_type, t_amt, t_cat, t_back = (rng(tx, c, 2, TX_LAST) for c in ("A", "B", "C", "D", "G"))

    def spent(frm: str, to: str, extra: str = "") -> str:
        return (f'SUMIFS({t_amt},{t_date},">="&{frm},{t_date},"<="&{to},{t_type},"expense",{t_back},"<>Yes"{extra})')

    kpi(ws, "B8", "B9", "Sleep last night", f"=SUM({LISTS}!$AA$5:$AA$52)/2", HOURS_FMT)
    kpi(ws, "C8", "C9", "Logged today", f"={LISTS}!$AB$5", HOURS_FMT)
    kpi(ws, "F8", "F9", "Spent today", f"={spent('$C$4', '$C$4')}", MONEY_FMT)
    kpi(ws, "G8", "G9", "This week", f"={spent('$C$5', '$D$5')}", MONEY_FMT)
    kpi(ws, "H8", "H9", "This month", f"={spent('$C$6', '$D$6')}", MONEY_FMT)
    kpi(ws, "I8", "I9", "Income this month",
        f'=SUMIFS({t_amt},{t_date},">="&$C$6,{t_date},"<="&$D$6,{t_type},"income")', MONEY_FMT)
    kpi(ws, "K8", "K9", "Owed to me", f"=SUM({LISTS}!$AG$5:$AG${4 + OWED_LAST - 1})", MONEY_FMT)
    kpi(ws, "L8", "L9", "Mood, 14-day avg", f'=IFERROR(AVERAGE({LISTS}!$AE$5:$AE${4 + MOOD_DAYS}),"–")', "0.0")
    for c in ("B", "C", "F", "G", "H", "I", "K", "L"):
        ws[f"{c}9"].border = BOTTOM

    # ---- Time ----
    head = 12
    table_head(ws, head, {"B": "Category", "C": "Today", "D": "This week"}, "B11", "Your time")
    for k in range(1, N_TIME + 1):
        r, lr = head + k, 4 + k
        ws[f"B{r}"] = f'={LISTS}!$G${lr}'
        ws[f"C{r}"] = f'=IF($B{r}="","",INDEX({LISTS}!$S${lr}:$Y${lr},1,$C$4-$C$5+1))'
        ws[f"D{r}"] = f'=IF($B{r}="","",SUM({LISTS}!$S${lr}:$Y${lr}))'
        ws[f"C{r}"].number_format = ws[f"D{r}"].number_format = HOURS_FMT
    time_area = f"C{head + 1}:D{head + N_TIME}"
    ws.conditional_formatting.add(time_area, FormulaRule(formula=[f"C{head + 1}=0"], font=Font(color=MUTED_INK)))
    ws[f"B{head + N_TIME + 1}"] = ("A half-hour with two categories (Food + Family) counts half an hour for each, "
                                   "as in the app.")
    ws[f"B{head + N_TIME + 1}"].font = font(size=8, color=MUTED_INK, italic=True)

    # ---- Spending by category this month ----
    table_head(ws, head, {"F": "Category", "G": "Spent", "H": "Budget", "I": "Used"}, "F11", "Spending this month")
    for k in range(1, N_BUDGET + 1):
        r, lr = head + k, 4 + k
        ws[f"F{r}"] = f'={LISTS}!$J${lr}'
        ws[f"G{r}"] = f'=IF($F{r}="","",{spent("$C$6", "$D$6", f",{t_cat},$F{r}")})'
        ws[f"H{r}"] = f'=IF($F{r}="","",{LISTS}!$K${lr})'
        ws[f"I{r}"] = (f'=IF(OR($F{r}="",$H{r}=""),"",IF($H{r}<=0,IF($G{r}>0,"over budget",""),'
                       f'REPT("█",MIN(10,ROUND($G{r}/$H{r}*10,0)))&" "&TEXT($G{r}/$H{r},"0%")))')
        ws[f"G{r}"].number_format = ws[f"H{r}"].number_format = MONEY_FMT
        ws[f"I{r}"].font = font(color="5EA9A1")
    bars = f"I{head + 1}:I{head + N_BUDGET}"
    ws.conditional_formatting.add(bars, FormulaRule(formula=[f'AND(ISNUMBER($H{head + 1}),$G{head + 1}>$H{head + 1})'],
                                                    font=Font(color="E11D48", bold=True)))
    ws[f"F{head + N_BUDGET + 1}"] = "Set a Monthly budget for a category in Setup to see a bar."
    ws[f"F{head + N_BUDGET + 1}"].font = font(size=8, color=MUTED_INK, italic=True)

    # ---- Accounts ----
    acc_head = head + N_BUDGET + 4
    table_head(ws, acc_head, {"F": "Account", "G": "Balance"}, f"F{acc_head - 1}", "Accounts")
    for k in range(1, N_ACCOUNTS + 1):
        r, lr = acc_head + k, 4 + k
        ws[f"F{r}"] = f'={LISTS}!$P${lr}'
        ws[f"G{r}"] = f'=IF($F{r}="","",{LISTS}!$Q${lr})'
        ws[f"G{r}"].number_format = MONEY_FMT

    # ---- Habits ----
    table_head(ws, head, {"K": "Habit", "L": "This week", "M": "Streak"}, "K11", "Habits")
    for k in range(1, N_HABITS + 1):
        r, lr = head + k, 4 + k
        row = f"{LISTS}!${STREAK_FIRST}${lr}:${STREAK_LAST}${lr}"
        offsets = f"{LISTS}!${STREAK_FIRST}$3:${STREAK_LAST}$3"
        after_today = f"{LISTS}!${col(36)}${lr}:${STREAK_LAST}${lr}"
        ws[f"K{r}"] = f'={LISTS}!$L${lr}'
        ws[f"L{r}"] = f'=IF($K{r}="","",SUMPRODUCT({row},--({offsets}<=$C$4-$C$5))&" of "&($C$4-$C$5+1))'
        # Today not done yet doesn't break the run: it counts back from yesterday.
        streak = f"{LISTS}!${STREAK_FIRST}${lr}+IFERROR(MATCH(0,{after_today},0)-1,{STREAK_DAYS - 1})"
        ws[f"M{r}"] = f'=IF($K{r}="","",IF({streak}>={STREAK_DAYS},"{STREAK_DAYS}+ days",{streak}&IF({streak}=1," day"," days")))'
        ws[f"L{r}"].alignment = ws[f"M{r}"].alignment = Alignment(horizontal="right")
    ws[f"K{head + N_HABITS + 1}"] = "Build habits only. Done = the Target count or more, or Yes."
    ws[f"K{head + N_HABITS + 1}"].font = font(size=8, color=MUTED_INK, italic=True)

    # ---- Mood ----
    mood_head = head + N_HABITS + 4
    table_head(ws, mood_head, {"K": "Day", "L": "Mood"}, f"K{mood_head - 1}", "Mood, last 14 days")
    for i in range(MOOD_DAYS):
        r = mood_head + 1 + i
        ws[f"K{r}"] = f"={LISTS}!$AC${5 + i}"
        ws[f"K{r}"].number_format = "ddd d mmm"
        ws[f"K{r}"].alignment = Alignment(horizontal="left")
        ws[f"L{r}"] = f"={LISTS}!$AE${5 + i}"
        ws[f"L{r}"].alignment = Alignment(horizontal="right")
    chart = BarChart()
    chart.type = "col"
    chart.style = 2
    chart.height, chart.width = 7, 22
    data = Reference(ws, min_col=12, min_row=mood_head, max_row=mood_head + MOOD_DAYS)
    cats = Reference(ws, min_col=11, min_row=mood_head + 1, max_row=mood_head + MOOD_DAYS)
    chart.add_data(data, titles_from_data=True)
    chart.set_categories(cats)
    chart.legend = None
    chart.roundedCorners = False
    chart.y_axis.scaling.min = 0
    chart.y_axis.scaling.max = 5
    chart.y_axis.majorUnit = 1
    chart.y_axis.delete = False
    chart.x_axis.delete = False
    chart.x_axis.number_format = "d mmm"
    chart.y_axis.majorGridlines = None
    series = chart.series[0]
    series.graphicalProperties.solidFill = "A5D8D3"
    series.graphicalProperties.line.solidFill = "5EA9A1"
    chart.gapWidth = 60
    chart_row = head + N_TIME + 3
    ws[f"B{chart_row}"] = "Mood chart"
    ws[f"B{chart_row}"].font = font(size=12, bold=True)
    ws.add_chart(chart, f"B{chart_row + 1}")
    ws.freeze_panes = "A3"
    # Arial everywhere: cells written without a font of their own get the body font
    for line in ws.iter_rows():
        for cell in line:
            if cell.value is not None and cell.font.name != FONT:
                cell.font = font()



# ---------------------------------------------------------------------------------------------
# Start here
# ---------------------------------------------------------------------------------------------

TEMPLATE_URL = "https://github.com/Maouriyan/realistic-tracker/raw/main/excel/realistic-tracker-template.xlsx"
EXAMPLE_URL = "https://github.com/Maouriyan/realistic-tracker/raw/main/excel/realistic-tracker-example.xlsx"
EXAMPLE_BANNER = ("This is an example filled with made-up data, to show how it works. "
                  "To start your own, download the blank template.")

START = [
    ("title", "Realistic Tracker · Excel template"),
    ("p", "A calm, private place to log your day: hours, habits, mood, numbers like weight, money and who owes you. "
          "It's an ordinary spreadsheet with no macros. It works in Excel, Google Sheets and LibreOffice."),
    ("p", "New here? The Examples tab (next to this one) shows a few filled-in rows for every sheet you type into, "
          "with a note on what each row means. Nothing on it is counted or imported."),
    ("link", "Want to see it all filled in? Download the example workbook: two weeks of made-up data with the "
             "Dashboard lit up (realistic-tracker-example.xlsx).", EXAMPLE_URL),
    ("h", "The tabs"),
    ("b", "Dashboard: your day, week and month at a glance. It fills itself in; you don't type there."),
    ("b", "Hours: one row per day, one column per half-hour. Every day of 2027 is already there."),
    ("b", "Habits: tick off your habits each day. Daily: mood (1 to 5), plus weight and steps."),
    ("b", "Transactions: what you spend and earn. Accounts: your bank accounts, cash and cards (optional)."),
    ("b", "Owed to me and Owed payments: money people owe you, and what they've paid back."),
    ("b", "Tasks, Weekly tasks and Journal: a daily plan, a weekly list and a few lines a day."),
    ("b", "Setup: your categories, habits, numbers and money categories. Preferences: currency and a few settings. "
          "Account history, Import rules and _meta are used by the app; you can leave them alone."),
    ("h", "Log a day"),
    ("n", "1. Hours: find today's row. In each half-hour cell, pick what you were doing from the dropdown "
          "(Sleep, Work, Food...). Doing two things at once? Type both joined by \" + \", such as Food + Family. "
          "Leave a cell blank if you're not sure."),
    ("n", "2. Habits: in today's row, type 1 (or Yes) under each habit you did. For a counted habit type how many, "
          "such as 8 for Drink water. Junk food is a habit to avoid: type 1 on a day you had it, and leave it blank otherwise."),
    ("n", "3. Daily: type your mood from 1 (low) to 5 (great), and your weight or steps if you track them."),
    ("n", "4. Transactions: add a row for each thing you spend: the date, Type expense, the Amount (just the number), "
          "and pick a Category. Income works the same way with Type income."),
    ("p", "To log a day outside 2027, type its date (such as 2026-12-31) in the first empty row of Hours, Habits or "
          "Daily. Keep one row per date."),
    ("h", "Make it yours"),
    ("b", "Setup holds the lists behind the dropdowns. Add a row to add something: for example Type Time category, "
          "Label Gardening, Color #bbf7d0. Rename a label by typing over it. To hide one without losing its history, "
          "type Yes under Archived."),
    ("b", "New habits also need a column in Habits headed with the exact same label. New numbers (Metric) need a "
          "column in Daily headed Label (unit), such as Sleep (h)."),
    ("b", "Set a Monthly budget on an expense category to see a budget bar on the Dashboard."),
    ("b", "Colours in Hours: the 15 starter categories are coloured automatically. A category you add or rename "
          "stays uncoloured unless you add a rule (Home → Conditional Formatting in Excel, Format → Conditional "
          "formatting in Google Sheets). It still counts everywhere else."),
    ("b", "Currency: the template uses USD. Change currency on the Preferences sheet to your own code, such as EUR, "
          "GBP or INR, and locale too (such as en-GB) if you like. Weight is in lb; to use kg, change weightUnit to "
          "kg, the Unit of Weight in Setup, and the Daily header to Weight (kg)."),
    ("h", "Please don't rename the sheets or the header rows"),
    ("p", "Don't rename the sheets or the header rows (row 1 of each sheet). That's what lets the Realistic Tracker "
          "app import this file. Grey columns such as id and updatedAt are for the app: leave them blank."),
    ("h", "Move to the app whenever you like"),
    ("p", "Realistic Tracker is a free app that runs in your browser and keeps everything on your device. To bring "
          "everything from this spreadsheet across: in the app, go to Settings → Data → Restore and choose this file "
          "(on first start, use Restore from a backup instead). Save the file as .xlsx first: in Google Sheets, "
          "File → Download → Microsoft Excel (.xlsx). Going the other way, you can copy rows from an app backup and "
          "paste them into these sheets."),
    ("h", "Google Sheets"),
    ("p", "Upload this file to Google Drive, then open it with Google Sheets (or use File → Import in Sheets). "
          "Everything works there, though a few small touches may look different, such as the mood chart."),
    ("h", "Privacy"),
    ("p", "This file stays wherever you keep it. Nothing is sent anywhere, and nobody else can see it unless you "
          "share it."),
    ("h", "Limits"),
    ("p", "The Dashboard reads up to 2,000 days in Hours, Habits and Daily, 5,000 transactions, 1,000 Owed to me rows "
          "and 300 Setup rows. It shows up to 30 time categories, 20 expense categories, 15 build habits and "
          "15 accounts. Habit streaks are counted up to 90 days back."),
]

BANNER_FILL = "FEF3C7"
BANNER_INK = "92400E"


def banner(cell) -> None:
    """The "this is made-up data" line on the example workbook, linking to the blank template."""
    cell.value = EXAMPLE_BANNER
    cell.hyperlink = TEMPLATE_URL
    cell.font = font(size=11, bold=True, color=BANNER_INK)
    cell.fill = fill(BANNER_FILL)
    cell.alignment = Alignment(wrap_text=True, vertical="center", indent=1)


def build_start(ws, example: bool = False) -> None:
    ws.sheet_properties.tabColor = "A7F3D0"
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 3
    ws.column_dimensions["B"].width = 100
    if example:
        banner(ws["B1"])
        ws.row_dimensions[1].height = 36
    r = 2
    for kind, text, *rest in START:
        c = ws.cell(row=r, column=2, value=("•  " + text) if kind == "b" else text)
        if kind == "title":
            c.font = font(size=20, bold=True, color=ACCENT)
            ws.row_dimensions[r].height = 32
            r += 1
        elif kind == "h":
            c.value = None  # a blank row before each heading
            r += 1
            c = ws.cell(row=r, column=2, value=text)
            c.font = font(size=13, bold=True)
            c.border = BOTTOM
            ws.row_dimensions[r].height = 22
        else:
            if kind == "link":
                c.hyperlink = rest[0]
                c.font = font(size=11, color=ACCENT, bold=True)
            else:
                c.font = font(size=11, color=SOFT_INK if kind == "p" else INK)
            c.alignment = Alignment(wrap_text=True, vertical="top", indent=1 if kind in ("b", "n") else 0)
            lines = max(1, math.ceil(len(text) / 108))
            ws.row_dimensions[r].height = 16 * lines + 4
        r += 1


# ---------------------------------------------------------------------------------------------
# Examples: a sheet of explained example rows. Its name isn't a backup sheet, so the app ignores it
# and the Dashboard never reads it.
# ---------------------------------------------------------------------------------------------

TIME_COLOR = {label: PALETTE[i % 16] for i, (label, _) in enumerate(TIME_CATEGORIES)}
TIME_ORDER = [label for label, _ in TIME_CATEGORIES]


def slot_colour(cell: str | None) -> str | None:
    """The fill the Hours sheet gives a cell: the first of its labels in Setup order."""
    if not cell:
        return None
    labels = {p.strip().lower() for p in cell.split(JOINER)}
    for label in TIME_ORDER:
        if label.lower() in labels:
            return TIME_COLOR[label]
    return None


def day_of_slots(ranges: list[tuple[str, str, str]]) -> list[str]:
    """48 labels from ("06:30", "07:30", "Getting ready") ranges; "24:00" ends the day. Every half-hour must be covered."""
    out: list[str | None] = [None] * 48
    idx = lambda t: int(t[:2]) * 2 + (1 if t[3:] == "30" else 0)  # noqa: E731
    for start, end, label in ranges:
        for i in range(idx(start), idx(end)):
            assert out[i] is None, (start, label)
            out[i] = label
    assert all(out), ranges
    return out  # type: ignore[return-value]


EXAMPLE_DAY = day_of_slots([
    ("00:00", "06:30", "Sleep"), ("06:30", "07:30", "Getting ready"), ("07:30", "08:30", "Commute/Travel"),
    ("08:30", "10:30", "Deep work"), ("10:30", "11:30", "Meetings"), ("11:30", "12:00", "Work"),
    ("12:00", "13:00", "Food"), ("13:00", "17:00", "Work"), ("17:00", "18:00", "Commute/Travel"),
    ("18:00", "19:00", "Exercise"), ("19:00", "20:00", "Food + Family"), ("20:00", "21:00", "Family"),
    ("21:00", "22:30", "Rest"), ("22:30", "23:00", "Getting ready"), ("23:00", "24:00", "Sleep"),
])

D = dt.date
EXAMPLES: list[dict] = [
    {
        "sheet": "Hours",
        "about": "One row per day, one column per half-hour. Each cell is what you were doing in the half-hour "
                 "starting at that time, so 09:30 means 09:30 to 10:00. Colours are the same as on the real Hours sheet.",
        "rows": [
            ([D(2027, 1, 12), *EXAMPLE_DAY],
             "A full weekday: asleep until 06:30, getting ready, a commute, deep work, meetings and work, lunch "
             "(Food), the gym after work (Exercise), then dinner with the family. At 19:00 and 19:30 the cell says "
             "Food + Family: two things at once. Each label gets the full half-hour, so this counts as 1 h of Food "
             "and 1 h of Family."),
            ([D(2027, 1, 13), *(["Sleep"] * 14), "Getting ready", "Getting ready", *([None] * 32)],
             "A day you've only filled in up to breakfast. Blank cells are fine: they're simply not counted."),
        ],
    },
    {
        "sheet": "Habits",
        "about": "One column per habit. Type 1 (or Yes) on a day you did it, or how many for a counted habit.",
        "rows": [
            ([D(2027, 1, 12), 1, "Yes", 8, 1, None],
             "Exercised, meditated (1 and Yes both mean done) and read. 8 glasses of water meets Drink water's "
             "target of 8. Junk food is blank: none that day."),
            ([D(2027, 1, 13), None, 1, 5, None, 1],
             "Meditated only. 5 glasses is logged but short of 8, so it isn't done. Junk food 1 means you had some, "
             "which breaks that habit's 'avoid' streak."),
        ],
    },
    {
        "sheet": "Daily",
        "about": "Your mood from 1 (low) to 5 (great), plus the numbers you track. Leave any cell blank.",
        "rows": [
            ([D(2027, 1, 12), 4, None, 168.2, 9400], "A good day (4 of 5). Weight and steps logged; Balance is optional and left blank."),
            ([D(2027, 1, 13), 3, None, None, 6200], "An okay day. No weigh-in, so Weight stays blank."),
        ],
    },
    {
        "sheet": "Transactions",
        "about": "Money in and out. Type is expense, income or transfer; Amount is a plain positive number.",
        "rows": [
            ([D(2027, 1, 12), "expense", 54.20, "Groceries", "Checking", None, None, "Weekly shop"],
             "An everyday expense: 54.20 spent on Groceries from the Checking account. It counts towards this "
             "month's Groceries budget."),
            ([D(2027, 1, 15), "income", 3200, "Salary", "Checking", None, None, "January pay"],
             "Income: money coming in. It isn't spending, so it doesn't touch your budgets."),
            ([D(2027, 1, 15), "transfer", 500, None, "Checking", "Savings", None, "Monthly saving"],
             "A transfer between two of your own accounts: from Account (Checking) to To account (Savings). "
             "No category, and it isn't spending."),
            ([D(2027, 1, 16), "expense", 48, "Eating out", "Checking", None, "Yes", "Dinner, Sam pays me back"],
             "Get back = Yes: you paid, but Sam will pay you back. It isn't counted as your spending. Add it to "
             "Owed to me if you want to keep track of it."),
        ],
    },
    {
        "sheet": "Owed to me",
        "about": "Money other people owe you. Fill in Settled (a date) once it's all paid back.",
        "rows": [
            ([D(2027, 1, 5), "Sam", "lent", "Concert ticket", 60, D(2027, 1, 31), "Checking"],
             "You lent Sam 60 from Checking, to be paid back by 31 Jan. Settled is blank, so all 60 is still owed."),
            ([D(2027, 1, 8), "Priya", "lent", "Taxi to the airport", 40],
             "You lent Priya 40. She has paid back 15 so far (see Owed payments below), so 25 is still owed."),
        ],
    },
    {
        "sheet": "Owed payments",
        "about": "Money you've been paid back, one row per payment.",
        "rows": [
            ([D(2027, 1, 12), None, "Priya", 15, "Checking", "First half"],
             "Priya paid back 15 into Checking. Owed id is blank: the payment is matched to her Owed to me row by "
             "Who. (If someone owes you twice, give each row an id of your own and type it here.)"),
        ],
    },
    {
        "sheet": "Tasks",
        "about": "Your plan for a day: time blocks, and the tasks inside them. Start and End are 24-hour times.",
        "rows": [
            ([D(2027, 1, 12), "Morning focus", "08:30", "10:30", "Finish the quarterly report", "Yes"],
             "A block from 08:30 to 10:30 with one task in it, finished (Done = Yes)."),
            ([D(2027, 1, 12), "Morning focus", "08:30", "10:30", "Reply to Priya's email"],
             "Same Date, Block, Start and End, so it's a second task in the same block. Not done yet."),
            ([D(2027, 1, 12), "Errands", "17:30", "18:00", "Pick up the dry cleaning"],
             "Another block later in the day."),
        ],
    },
    {
        "sheet": "Weekly tasks",
        "about": "A to-do list for the week, sorted into the Weekly groups from Setup.",
        "rows": [
            ([D(2027, 1, 10), "Big tasks", "Plan the team offsite", "Yes"],
             "Week start is the Sunday the week begins (a Monday if you set weekStart to mon). Done this week."),
            ([D(2027, 1, 10), "Small tasks", "Book a dentist appointment"], "Still to do this week."),
            ([D(2027, 1, 10), "Personal", "Call Grandma on Sunday"], "Groups keep the list tidy: Big tasks, Small tasks, Admin, Personal."),
        ],
    },
    {
        "sheet": "Journal",
        "about": "A few lines a day, if you like.",
        "rows": [
            ([D(2027, 1, 12), "Good focus this morning. Dinner with the family, early night."], "One row per day: the date and your note."),
            ([D(2027, 1, 13), "Tired after a short night. Skipped the gym."], "Write as much or as little as you want."),
        ],
    },
    {
        "sheet": "Setup",
        "about": "The lists behind the dropdowns. The starter set is already there; add a row to add something.",
        "rows": [
            (["Time category", "Gardening", "#bbf7d0"],
             "A new time category for the Hours dropdown. Color is a colour code. (Hours won't colour it until you "
             "add a conditional formatting rule.)"),
            (["Habit", "Stretch", None, "build", 1],
             "A new habit to build, done once a day (Target 1). Also add a column headed Stretch on Habits."),
            (["Money category", "Groceries", "#fecaca", "expense", None, None, None, 400],
             "A Monthly budget of 400 on Groceries: the Dashboard shows a bar of this month's spending against it."),
        ],
    },
    {
        "sheet": "Accounts",
        "about": "Your accounts, with today's balance. Optional, but Transactions can then pick them.",
        "rows": [
            (["Checking", "bank", 1250], "Your everyday bank account."),
            (["Savings", "savings", 4000], "A savings account; transfers can move money into it."),
            (["Visa", "credit_card", 320], "For a credit card, Balance is what you owe on it."),
        ],
    },
]

EX_NOTE_COL, EX_FIRST_COL = 2, 3  # B: what the row means; the tab's own columns start at C


def build_examples(ws) -> None:
    ws.sheet_properties.tabColor = "FDE68A"
    ws.sheet_view.showGridLines = False
    ws.column_dimensions["A"].width = 2
    ws.column_dimensions["B"].width = 46
    ws.column_dimensions["C"].width = 12
    for i in range(4, 4 + 48):
        ws.column_dimensions[col(i)].width = 9.5
    ws["B1"] = "Examples only. Nothing on this sheet is counted on the Dashboard or brought into the app."
    ws["B1"].font = font(size=13, bold=True, color=BANNER_INK)
    ws["B1"].fill = fill(BANNER_FILL)
    ws.row_dimensions[1].height = 26
    ws["B2"] = ("Each block shows a tab's exact header row with a few made-up rows, and a note on what each row means. "
                "Type your own rows on the real tabs.")
    ws["B2"].font = font(size=10, color=SOFT_INK, italic=True)
    r = 4
    wrap = Alignment(wrap_text=True, vertical="top")
    for ex in EXAMPLES:
        headers = header_of(ex["sheet"])
        ws.cell(row=r, column=2, value=ex["sheet"]).font = font(size=13, bold=True)
        ws.cell(row=r, column=2).border = BOTTOM
        ws.row_dimensions[r].height = 22
        ws.cell(row=r + 1, column=2, value=ex["about"]).font = font(size=10, color=SOFT_INK)
        r += 2
        note_head = ws.cell(row=r, column=EX_NOTE_COL, value="What this row means")
        note_head.font = font(size=9, bold=True, italic=True, color=SOFT_INK)
        note_head.fill = fill(MUTED_FILL)
        note_head.border = BOTTOM
        for i, h in enumerate(headers):
            c = ws.cell(row=r, column=EX_FIRST_COL + i, value=h)
            muted = h in MUTED_COLS
            c.font = font(size=9, bold=True, color=MUTED_INK if muted else INK)
            c.fill = fill(MUTED_FILL if muted else HEADER_FILL)
            c.border = BOTTOM
            c.alignment = Alignment(wrap_text=True, vertical="center",
                                    horizontal="center" if ex["sheet"] == "Hours" and i else "left")
        ws.row_dimensions[r].height = 26
        r += 1
        for values, meaning in ex["rows"]:
            n = ws.cell(row=r, column=EX_NOTE_COL, value=meaning)
            n.font = font(size=9, italic=True, color=SOFT_INK)
            n.alignment = wrap
            lines = math.ceil(len(meaning) / 52)
            for i, v in enumerate(values):
                h = headers[i]
                c = ws.cell(row=r, column=EX_FIRST_COL + i, value=v)
                c.font = font(size=9 if ex["sheet"] != "Hours" else 8)
                c.alignment = Alignment(wrap_text=True, vertical="top",
                                        horizontal="center" if ex["sheet"] == "Hours" and i else None)
                if h in DATE_COLS and isinstance(v, dt.date):
                    c.number_format = DATE_FMT
                elif h in AMOUNT_COLS and isinstance(v, (int, float)):
                    c.number_format = MONEY_FMT
                if ex["sheet"] == "Hours" and i and slot_colour(v):
                    c.fill = fill(slot_colour(v))
                if h == "Color" and v:
                    c.fill = fill(v)
                if isinstance(v, str):
                    width = 12 if i == 0 else 9.5
                    lines = max(lines, math.ceil(len(v) / (width * 1.15)))
            ws.row_dimensions[r].height = max(16, 12.5 * lines + 4)
            r += 1
        r += 2


# ---------------------------------------------------------------------------------------------
# The example workbook: two weeks of made-up data, 1 to 14 January 2027
# ---------------------------------------------------------------------------------------------

EXAMPLE_TODAY = dt.date(2027, 1, 14)
EXAMPLE_DAYS = [dt.date(2027, 1, d) for d in range(1, 15)]


def example_hours(day: dt.date) -> list[str]:
    wd = day.weekday()  # Mon 0 .. Sun 6
    if wd >= 5 or day == dt.date(2027, 1, 1):  # weekends and New Year's Day
        sat = wd == 5
        return day_of_slots([
            ("00:00", "08:00", "Sleep"), ("08:00", "09:00", "Food + Family"),
            ("09:00", "10:30", "Exercise" if sat else "Chores"), ("10:30", "12:00", "Chores" if sat else "Hobbies"),
            ("12:00", "13:00", "Food"), ("13:00", "16:00", "Friends" if sat else "Family"), ("16:00", "18:00", "Rest"),
            ("18:00", "19:00", "Partner" if sat else "Learning"), ("19:00", "20:00", "Food + Family"),
            ("20:00", "22:30", "Partner" if sat else "Rest"), ("22:30", "23:30", "Rest"), ("23:30", "24:00", "Sleep"),
        ])
    wake = {0: "06:30", 1: "06:00", 2: "06:30", 3: "07:00", 4: "06:30"}[wd]
    gym = wd in (0, 2, 4)
    return day_of_slots([
        ("00:00", wake, "Sleep"), (wake, "07:30", "Getting ready"), ("07:30", "08:30", "Commute/Travel"),
        ("08:30", "10:30", "Deep work"),
        *([("10:30", "12:00", "Meetings")] if wd in (1, 3) else [("10:30", "11:30", "Meetings"), ("11:30", "12:00", "Work")]),
        ("12:00", "13:00", "Food + Friends" if wd == 4 else "Food"),
        *([("13:00", "15:00", "Work"), ("15:00", "16:00", "Learning"), ("16:00", "17:00", "Work")] if wd == 2
          else [("13:00", "17:00", "Work")]),
        ("17:00", "18:00", "Commute/Travel"), ("18:00", "19:00", "Exercise" if gym else "Chores"),
        ("19:00", "20:00", "Food + Family"), ("20:00", "21:00", "Family"),
        ("21:00", "22:30", "Hobbies" if wd == 3 else "Rest"), ("22:30", "23:00", "Getting ready"), ("23:00", "24:00", "Sleep"),
    ])


# Habits columns: Exercise, Meditate, Drink water, Read, Junk food
EXAMPLE_WATER = [6, 8, 7, 9, 8, 8, 5, 8, 8, 7, 8, 9, 8, 6]
EXAMPLE_READ = {3, 5, 7, 10, 11, 12, 13, 14}
EXAMPLE_JUNK = {2, 9}
EXAMPLE_MOOD = [4, 3, 4, 3, 4, 4, 2, 4, 5, 4, 3, 4, 4, 5]
EXAMPLE_STEPS = [6200, 8100, 5400, 9800, 7600, 10400, 6900, 11200, 12800, 5100, 9900, 8700, 10300, 7400]

EXAMPLE_BUDGETS = {"Groceries": 400, "Eating out": 120, "Transport": 150, "Rent/Bills": 1600, "Shopping": 200,
                   "Health": 80, "Entertainment": 100, "Other": 100}
EXAMPLE_ACCOUNTS = [("Checking", "bank", 2140.55), ("Savings", "savings", 5500), ("Cash", "cash", 60),
                    ("Visa", "credit_card", 245.30)]
J = lambda d: dt.date(2027, 1, d)  # noqa: E731
# Date, Type, Amount, Category, Account, To account, Get back, Note
EXAMPLE_TX = [
    (J(1), "expense", 1450, "Rent/Bills", "Checking", None, None, "January rent"),
    (J(1), "income", 3200, "Salary", "Checking", None, None, "Pay"),
    (J(2), "transfer", 500, None, "Checking", "Savings", None, "Monthly saving"),
    (J(2), "expense", 86.40, "Groceries", "Checking", None, None, "Big shop"),
    (J(3), "expense", 32.50, "Eating out", "Visa", None, None, "Brunch"),
    (J(4), "expense", 30, "Transport", "Checking", None, None, "Bus pass top-up"),
    (J(5), "expense", 25, "Health", "Visa", None, None, "Pharmacy"),
    (J(5), "expense", 60, "Entertainment", "Visa", None, None, "Concert ticket"),
    (J(6), "transfer", 80, None, "Checking", "Cash", None, "Cash machine"),
    (J(6), "expense", 54.20, "Groceries", "Checking", None, None, "Weekly shop"),
    (J(7), "expense", 18.75, "Eating out", "Cash", None, None, "Lunch out"),
    (J(8), "expense", 46, "Eating out", "Visa", None, None, "Dinner with Priya"),
    (J(9), "expense", 71.15, "Groceries", "Checking", None, None, "Weekly shop"),
    (J(9), "expense", 39.99, "Shopping", "Visa", None, None, "Running shoes"),
    (J(10), "expense", 27.80, "Eating out", "Visa", None, None, "Takeaway"),
    (J(10), "income", 120, "Other income", "Cash", None, None, "Sold the old bike"),
    (J(11), "expense", 45, "Transport", "Visa", None, None, "Fuel"),
    (J(11), "expense", 15.99, "Entertainment", "Visa", None, None, "Streaming"),
    (J(12), "expense", 14.50, "Eating out", "Cash", None, None, "Coffee and cake"),
    (J(13), "expense", 48.90, "Groceries", "Checking", None, None, "Weekly shop"),
    (J(13), "expense", 64, "Eating out", "Visa", None, "Yes", "Team dinner, work pays me back"),
    (J(14), "expense", 22, "Eating out", "Cash", None, None, "Lunch with Sam"),
    (J(14), "expense", 12.60, "Other", "Cash", None, None, "Birthday card and stamps"),
]
EXAMPLE_OWED = [
    (J(5), "Sam", "lent", "Concert ticket", 60, J(31), "Checking"),
    (J(8), "Priya", "lent", "Taxi to the airport", 40, None, None),
]
EXAMPLE_PAYMENTS = [(J(12), None, "Priya", 15, "Checking", "First half")]
# Date, Block, Start, End, Task, Done
EXAMPLE_TASKS = [
    (J(13), "Morning focus", "08:30", "10:30", "Draft the quarterly report", "Yes"),
    (J(13), "Morning focus", "08:30", "10:30", "Review Priya's slides", "Yes"),
    (J(13), "Errands", "17:30", "18:00", "Post the parcel", "Yes"),
    (J(14), "Morning focus", "08:30", "10:30", "Finish the quarterly report", "Yes"),
    (J(14), "Morning focus", "08:30", "10:30", "Reply to Sam about the weekend", None),
    (J(14), "Evening", "20:00", "21:00", "Plan next week's meals", None),
]
# Week start, Group, Task, Done
EXAMPLE_WEEKLY = [
    (J(3), "Big tasks", "Set up the new budget", "Yes"),
    (J(3), "Small tasks", "Renew the bus pass", "Yes"),
    (J(3), "Personal", "Book a haircut", "Yes"),
    (J(10), "Big tasks", "Quarterly report", None),
    (J(10), "Big tasks", "Plan the team offsite", "Yes"),
    (J(10), "Small tasks", "Book a dentist appointment", None),
    (J(10), "Admin", "File the expense claim for the team dinner", None),
    (J(10), "Personal", "Call Grandma", "Yes"),
]
EXAMPLE_JOURNAL = [
    (J(1), "New year, fresh start. Long walk with the family and an early night."),
    (J(5), "Back into the routine. The gym felt hard but good."),
    (J(9), "Big shop, new running shoes, too many snacks."),
    (J(13), "Team dinner ran late. Good chat with Priya about the offsite."),
]


def add_example_data(wb: Workbook) -> None:
    banner(wb["Dashboard"]["B3"])
    wb["Dashboard"].merge_cells("B3:M3")
    wb["Dashboard"].row_dimensions[3].height = 30
    wb["Dashboard"]["C4"] = EXAMPLE_TODAY  # pinned, so every section has something to show
    wb["Dashboard"]["D4"] = "(example date)"
    wb["Dashboard"]["D4"].font = font(size=9, italic=True, color=SOFT_INK)
    hours, habits, daily = wb["Hours"], wb["Habits"], wb["Daily"]
    for i, day in enumerate(EXAMPLE_DAYS):
        r = 2 + (day - dt.date(YEAR, 1, 1)).days
        for slot, label in enumerate(example_hours(day)):
            hours.cell(row=r, column=2 + slot, value=label)
        d = day.day
        exercised = "Exercise" in example_hours(day)
        for c, v in enumerate([1 if exercised else None, 1 if d != 2 else None, EXAMPLE_WATER[i],
                               1 if d in EXAMPLE_READ else None, 1 if d in EXAMPLE_JUNK else None], start=2):
            habits.cell(row=r, column=c, value=v)
        daily.cell(row=r, column=2, value=EXAMPLE_MOOD[i])
        if day.weekday() in (0, 3, 5) or d == 1:  # weigh-ins on Mondays, Thursdays and Saturdays
            daily.cell(row=r, column=4, value=round(171.0 - 0.18 * i, 1))
        daily.cell(row=r, column=5, value=EXAMPLE_STEPS[i])
    setup = wb["Setup"]
    for r in range(2, SETUP_LAST):
        if setup.cell(row=r, column=1).value == "Money category" and setup.cell(row=r, column=2).value in EXAMPLE_BUDGETS:
            setup.cell(row=r, column=8, value=EXAMPLE_BUDGETS[setup.cell(row=r, column=2).value])
    for row in EXAMPLE_ACCOUNTS:
        wb["Accounts"].append(row)
    for row in EXAMPLE_TX:
        wb["Transactions"].append(list(row))
    for row in EXAMPLE_OWED:
        wb["Owed to me"].append(list(row))
    for row in EXAMPLE_PAYMENTS:
        wb["Owed payments"].append(list(row))
    for row in EXAMPLE_TASKS:
        wb["Tasks"].append(list(row))
    for row in EXAMPLE_WEEKLY:
        wb["Weekly tasks"].append(list(row))
    for row in EXAMPLE_JOURNAL:
        wb["Journal"].append(list(row))
    for name in ("Transactions", "Owed to me", "Owed payments", "Weekly tasks", "Journal", "Accounts"):
        ws = wb[name]
        headers = header_of(name)
        for line in ws.iter_rows(min_row=2):
            for cell in line:
                h = headers[cell.column - 1]
                if h in DATE_COLS and isinstance(cell.value, dt.date):
                    cell.number_format = DATE_FMT
                elif h in AMOUNT_COLS and isinstance(cell.value, (int, float)):
                    cell.number_format = MONEY_FMT
    for line in wb["Tasks"].iter_rows(min_row=2, max_col=1):
        line[0].number_format = DATE_FMT


# ---------------------------------------------------------------------------------------------


def build(sample: bool = False, example: bool = False) -> Workbook:
    wb = Workbook()
    start = wb.active
    start.title = "Start here"
    build_start(start, example=example)
    build_examples(wb.create_sheet("Examples"))
    dash = wb.create_sheet("Dashboard")
    sheets = build_data_sheets(wb)
    fill_preferences(sheets["Preferences"])
    fill_setup(sheets["Setup"])
    setup_accounts(sheets["Accounts"])
    setup_hours(sheets["Hours"])
    setup_habits(sheets["Habits"])
    setup_daily(sheets["Daily"])
    setup_transactions(sheets["Transactions"])
    setup_owed(sheets["Owed to me"], sheets["Owed payments"])
    setup_other(sheets)
    fill_meta(sheets["_meta"])
    build_lists(wb)
    build_dashboard(dash)
    if sample:
        add_sample_rows(wb)
    if example:
        add_example_data(wb)
    for ws in wb.worksheets:
        ws.sheet_view.zoomScale = 100
    wb.active = 0
    return wb


def add_sample_rows(wb: Workbook) -> None:
    """A few edge-case rows (wrong case, trailing spaces, ticks), with Today fixed at Wed 6 Jan 2027."""
    wb["Dashboard"]["C4"] = dt.date(2027, 1, 6)
    hours = wb["Hours"]  # row 2 is 2027-01-01, so 2027-01-0d is row d + 1
    for c in range(2 + 36, 2 + 48):   # 5 Jan 18:00-23:30 asleep (6 h)
        hours.cell(row=6, column=c, value="Sleep")
    for c in range(2, 2 + 14):        # 6 Jan 00:00-06:30 asleep (7 h)
        hours.cell(row=7, column=c, value="Sleep")
    hours.cell(row=7, column=2 + 18, value="Food + Family")  # 09:00
    for c in range(2 + 19, 2 + 23):  # 09:30-11:00 Deep work (2 h)
        hours.cell(row=7, column=c, value="deep work")
    hours.cell(row=7, column=2 + 23, value="Work ")  # 11:30, trailing space
    hours.cell(row=5, column=2 + 20, value="Work")    # 4 Jan 10:00
    habits = wb["Habits"]
    habits.cell(row=5, column=2, value=1)       # Exercise on 4, 5 and 6 Jan
    habits.cell(row=6, column=2, value="Yes")
    habits.cell(row=7, column=2, value="x")
    habits.cell(row=7, column=4, value=8)       # Drink water: 8 glasses on 6 Jan
    habits.cell(row=6, column=4, value=5)       # 5 on 5 Jan: not done
    daily = wb["Daily"]
    daily.cell(row=6, column=2, value=3)
    daily.cell(row=7, column=2, value=4)
    daily.cell(row=7, column=4, value=152.4)
    setup = wb["Setup"]
    setup["H24"] = 400  # Groceries budget (Setup row 24 is the first money category)
    acc = wb["Accounts"]
    acc.append(["Checking", "bank", 1200])
    acc.append(["Cash", "cash", 80])
    tx = wb["Transactions"]
    for row in ([dt.date(2027, 1, 6), "expense", 42.5, "Groceries", "Checking"],
                [dt.date(2027, 1, 4), "expense", 12, "Eating out", "Cash"],
                [dt.date(2027, 1, 2), "Expense", 100, "groceries", "Checking"],
                [dt.date(2026, 12, 30), "expense", 999, "Groceries", "Checking"],
                [dt.date(2027, 1, 6), "expense", 30, "Eating out", "Checking", None, "Yes"],
                [dt.date(2027, 1, 5), "income", 2500, "Salary", "Checking"]):
        tx.append(row)
    owed = wb["Owed to me"]
    owed.append([dt.date(2027, 1, 3), "Sam", "lent", "Concert tickets", 60])
    owed.append([dt.date(2026, 12, 1), "Alex", "lent", "Old loan", 50, None, None, dt.date(2026, 12, 20)])
    wb["Owed payments"].append([dt.date(2027, 1, 5), None, "sam", 25])


FIXED_STAMP = "2026-12-23T00:00:00Z"


def save(wb: Workbook, path) -> None:
    """Saves with fixed timestamps (document properties and zip entries), so the same script gives the
    same bytes and a rebuild with no changes shows no diff."""
    wb.properties.creator = wb.properties.lastModifiedBy = "Realistic Tracker"
    buf = io.BytesIO()
    wb.save(buf)
    with zipfile.ZipFile(buf) as src, zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as out:
        for item in src.infolist():
            data = src.read(item.filename)
            if item.filename == "docProps/core.xml":
                data = re.sub(rb"(<dcterms:(?:created|modified)[^>]*>)[^<]*", rb"\g<1>" + FIXED_STAMP.encode(), data)
            info = zipfile.ZipInfo(item.filename, date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            out.writestr(info, data)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sample", metavar="OUT", help="write a copy with a few edge-case rows to OUT instead")
    args = ap.parse_args()
    if args.sample:
        save(build(sample=True), args.sample)
        print(f"wrote {args.sample}")
        return
    for path, example in ((OUT, False), (EXAMPLE_OUT, True)):
        save(build(example=example), path)
        print(f"wrote {path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
