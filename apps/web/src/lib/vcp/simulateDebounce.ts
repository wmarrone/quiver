/**
 * Lever edits collapse into one simulate call.
 * Vitest runs the same hooks with no delay so a smoke test is not racing a timer.
 */
export const ARCHIMEDES_SIMULATE_DEBOUNCE_MS = import.meta.env.MODE === 'test' ? 0 : 300
