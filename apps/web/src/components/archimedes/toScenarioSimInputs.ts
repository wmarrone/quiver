import type { ArchimedesScenarioInput, ArchimedesScenarioSimInput } from '@quiver/types'

/** Strip display chrome so rename/color changes do not refetch simulate. */
export function toScenarioSimInputs(
  scenarios: readonly ArchimedesScenarioInput[],
): ArchimedesScenarioSimInput[] {
  return scenarios.map((s) => ({
    id: s.id,
    vals: s.vals,
    ...(s.throughputSource != null ? { throughputSource: s.throughputSource } : {}),
  }))
}
