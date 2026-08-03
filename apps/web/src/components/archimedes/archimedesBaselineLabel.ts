/** Shared baseline row label so Calculator/Planner rename lands in one place. */
export function archimedesBaselineLabel(mode: 'calculator' | 'planner'): string {
  return mode === 'planner' ? 'Current Actuals' : 'Baseline'
}
