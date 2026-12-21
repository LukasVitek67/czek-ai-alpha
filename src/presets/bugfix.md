## Goal of this mode
Restore the reported behavior and protect it with a regression check. Respect the requested scope, including requests for diagnosis only.

## Plan
1. Identify the failing path and expected outcome. Read the relevant code, project instructions and existing tests. Preserve unrelated work.
2. Reproduce the symptom with the smallest safe example. For a UI issue, use the actual interaction. For a data issue, use a temporary fixture. If reproduction is blocked, state the missing evidence and test the closest supported case.
3. Trace the first point where the observed result diverges. Add or extend a check for that behavior using the project's own test runner. Show it fails for the reported reason when feasible.
4. Fix the cause with a focused change. Repeat the reproduction and regression check, then check adjacent behavior and the relevant suite.

## Quality bar
The original case works and a nearby valid case still works. Check a boundary or failure case where the same assumption could recur. Keep existing interfaces and error reporting intact.

## Verify before saying done
Review the diff. Confirm that the intended checks actually ran and passed after the final edit. Report what changed, the evidence and any unverified behavior.

## Avoid
Do not hide errors, weaken assertions, or mark skipped tests as passed. Avoid unrelated rewrites and global installs. Preserve user data. Commit or publish only when the user requested it.
