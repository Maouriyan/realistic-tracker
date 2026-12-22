import { describe, expect, it } from "vitest";
import { BREAKPOINTS, COLS, WIDGETS, defaultLayouts } from "@/widgets/registry";

describe("widget registry", () => {
  it("13 widgets, unique keys, every lg layout fits 12 cols", () => {
    expect(WIDGETS).toHaveLength(13);
    expect(new Set(WIDGETS.map((w) => w.key)).size).toBe(13);
    for (const w of WIDGETS) {
      const { x, y, w: width, h } = w.defaultLayout;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(width).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      expect(x + width).toBeLessThanOrEqual(12);
    }
  });

  it("no two default lg widgets overlap", () => {
    const boxes = WIDGETS.map((w) => w.defaultLayout);
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }),
    );
  });

  it("breakpoints lg/md/sm/xs have 12/8/4/1 columns", () => {
    expect(Object.keys(BREAKPOINTS)).toEqual(["lg", "md", "sm", "xs"]);
    expect(COLS).toEqual({ lg: 12, md: 8, sm: 4, xs: 1 });
  });

  it("default layouts give every widget a box that fits each breakpoint", () => {
    const layouts = defaultLayouts();
    for (const bp of ["lg", "md", "sm", "xs"] as const) {
      expect(layouts[bp].map((i) => i.i).sort()).toEqual(WIDGETS.map((w) => w.key).sort());
      for (const item of layouts[bp]) expect(item.x + item.w).toBeLessThanOrEqual(COLS[bp]);
    }
  });

  it("the default lg layout has no gaps: every cell of its 12 × 14 area is covered once", () => {
    const covered = new Map<string, number>();
    let rows = 0;
    for (const w of WIDGETS) {
      const b = w.defaultLayout;
      rows = Math.max(rows, b.y + b.h);
      for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.h; y++) covered.set(`${x},${y}`, (covered.get(`${x},${y}`) ?? 0) + 1);
    }
    expect(rows).toBe(14);
    for (let x = 0; x < 12; x++) for (let y = 0; y < rows; y++) expect(covered.get(`${x},${y}`)).toBe(1);
  });

  it("narrow layouts stack without overlaps or gaps inside each column", () => {
    const layouts = defaultLayouts();
    for (const bp of ["md", "sm", "xs"] as const) {
      const byColumn = new Map<number, { y: number; h: number }[]>();
      for (const b of layouts[bp]) byColumn.set(b.x, [...(byColumn.get(b.x) ?? []), { y: b.y, h: b.h }]);
      for (const boxes of byColumn.values()) {
        boxes.sort((p, q) => p.y - q.y);
        let y = 0;
        for (const b of boxes) {
          expect(b.y).toBe(y);
          y += b.h;
        }
      }
    }
  });

  it("phones stack the widgets in registry order, starting with the clock", () => {
    const xs = defaultLayouts().xs;
    expect([...xs].sort((p, q) => p.y - q.y).map((b) => b.i)).toEqual(WIDGETS.map((w) => w.key));
    expect(xs.every((b) => b.x === 0 && b.w === 1)).toBe(true);
  });
});
