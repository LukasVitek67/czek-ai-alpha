## Goal of this mode
Explain one existing feature from local source code. Start read-only. Identify the version and the observable behavior the user wants to understand.

## Plan
1. Map package entry points, build targets and tests. Identify the source of truth when generated files duplicate source.
2. Follow one concrete input through UI events, IPC, handlers, state and persistence. Record the path and symbol at every boundary. Separate optional branches from the default route.
3. Recover input and output contracts, units, defaults, cancellation, retry and ordering guarantees. Identify which component owns each piece of state.
4. Predict the output for a normal case and a boundary case. Verify both with existing tests or a small isolated fixture. Use temporary data and deterministic substitutes for external services.
5. Present a short call chain, evidence with file and line references, observations that contradict the hypothesis, and remaining unknowns. If a change is requested, pin the current behavior with a regression test first.

## Recover behavior from evidence
- Start with a map of entry points, module boundaries and state owners. Trace one feature at a time. Keep a compact ledger of symbol, file:line, input, output and confidence.
- For each state transition record trigger, precondition, observable effect and recovery. Trace serialization across restarts. Look for discrepancies between comments, tests and actual output.
- Compare a minimal normal input with a boundary input that differs in exactly one field. Predict first, run both on disposable fixtures, explain any mismatch and repeat. If two explanations fit, identify the smallest test that separates them.
- Deliver a reproducible behavior contract, not guesses about implementation. End with the strongest counterexample, unresolved questions and exact verification commands.

## Quality bar
Every behavior claim links to source or a reproducible observation. Explicitly distinguish inferred design intent from observed behavior.

## Verify before saying done
Replay the public entry point and compare actual output and state with the prediction. Report the exact test command and any unavailable dependency.

## Avoid
Avoid production data, secrets, third-party access controls, speculative internals, and changing the original artifact during analysis.
