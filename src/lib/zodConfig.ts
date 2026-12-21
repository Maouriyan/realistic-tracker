import { z } from "zod";

// zod's JIT fast path probes `Function("")` to see if eval is allowed. Our CSP forbids eval by design, so skip the
// probe: otherwise every page load raises a (caught, harmless) securitypolicyviolation report.
z.config({ jitless: true });
