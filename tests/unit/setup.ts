import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "@/lib/zodConfig";

afterEach(() => cleanup());

// jsdom does not implement scrollTo; the router calls it on navigation.
window.scrollTo = () => {};

// jsdom has no ResizeObserver; Radix Switch (and friends) measure with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
