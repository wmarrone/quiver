import type { VcpPlanKind } from '@quiver/types'

/** Human label for plan origin on the Plans list and Plan Details. */
export function vcpPlanKindLabel(kind: VcpPlanKind): string {
  return kind === 'planner' ? 'From actuals' : 'Virtual'
}
