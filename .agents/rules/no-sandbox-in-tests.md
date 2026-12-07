---
trigger: always_on
description: Never reference gitignored _sandbox/ or _localdata/ in tests or production code
---

# No `_sandbox` or `_localdata` in tests or production code

Canonical rule: [`.cursor/rules/no-sandbox-in-tests.mdc`](../../.cursor/rules/no-sandbox-in-tests.mdc).

- `_sandbox/` and `_localdata/` are gitignored (and `_localdata/` holds PHI-bearing partner copies) and do not exist in CI.
- Never `readFile`, `import`, or reference paths under `_sandbox/` or `_localdata/` in tests or production code.
- Use inline synthetic fixtures or committed redacted minimal JSON under `apps/api/src/**/__tests__/` with fake IDs and zero real patient/contact data.
