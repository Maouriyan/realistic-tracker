import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Pomodoro } from "@/widgets/Pomodoro";

const START = new Date(2026, 11, 22, 9, 0, 0).getTime();

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
});

const display = () => screen.getByRole("timer").textContent;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
/** Moves the clock without firing the interval, like a background tab whose timers are throttled. */
const sleepThroughBackground = (ms: number) => vi.setSystemTime(Date.now() + ms);
const tick = () => act(() => void vi.advanceTimersByTime(250));

describe("Pomodoro", () => {
  it("starts at 25:00 for work", () => {
    render(<Pomodoro />);
    expect(display()).toBe("25:00");
  });

  it("after 60s hidden with timers throttled, shows 24:00", () => {
    render(<Pomodoro />);
    click("Start");
    sleepThroughBackground(60_000);
    tick();
    expect(display()).toBe("24:00");
  });

  it("recalculates as soon as the tab becomes visible again", () => {
    render(<Pomodoro />);
    click("Start");
    sleepThroughBackground(90_000);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(display()).toBe("23:30");
  });

  it("pause freezes remaining", () => {
    render(<Pomodoro />);
    click("Start");
    sleepThroughBackground(30_000);
    tick();
    click("Pause");
    expect(display()).toBe("24:30");
    sleepThroughBackground(120_000);
    tick();
    expect(display()).toBe("24:30");
    click("Start");
    sleepThroughBackground(30_000);
    tick();
    expect(display()).toBe("24:00");
  });

  it("at zero it switches to a 5 minute break and stops", () => {
    render(<Pomodoro />);
    click("Start");
    sleepThroughBackground(25 * 60_000);
    tick();
    expect(display()).toBe("05:00");
    expect(screen.getByText("Break")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
  });

  it("stop returns to the full time; switch changes mode; reset goes back to work", () => {
    render(<Pomodoro />);
    click("Start");
    sleepThroughBackground(60_000);
    tick();
    click("Stop");
    expect(display()).toBe("25:00");
    click("Switch to break");
    expect(display()).toBe("05:00");
    click("Reset");
    expect(display()).toBe("25:00");
    expect(screen.getByText("Work")).toBeInTheDocument();
  });
});
