// Start every full build from an empty dist/ (the two targets write side by side).
import { rmSync } from "node:fs";
rmSync(new URL("../dist", import.meta.url), { recursive: true, force: true });
