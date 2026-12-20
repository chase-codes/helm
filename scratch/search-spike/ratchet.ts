// Measured floors/ceilings for the labeled corpus (356 curated+filler songs).
// RULES: a task that IMPROVES a metric MUST tighten its constant in the same
// commit — that is the ratchet. No task may loosen a value unless its plan step
// explicitly authorizes it. Latency is a local-machine guard with ~1.5x headroom,
// not a CI benchmark.
export const RATCHET = {
  // Quality floors (eval.test.ts)
  unweightedP1Min: 52,                // count of rank-1 hits over QUERIES (#14: stem tier lands the bare "traded" query; was 51 of 53, now 52 of 54)
  weightedP1MinPct: 97,               // intent-weighted p@1, percent (W6 #121: exact 97.62%, floored — unchanged)
  recall50MinPct: 98,                 // intent-weighted recall@50, percent (W6 #121: asbury target now inside top-50; was 97)
  // Stability ceilings (stability.test.ts)
  churnMax: 109,                      // top-1 changes across the same 780 keystrokes (was 136)
  monotonicityMax: 8,                 // intended song lost first place while typing (was 18)
  giveMeYourHandRegressionsMax: 0,    // hit→miss regressions replaying the reported bug
  // Perf ceiling (eval.test.ts latency loop)
  latencyMs3000Max: 6,                // warm mean was 72.5 ms here, now 3.4–3.6 ms
};
