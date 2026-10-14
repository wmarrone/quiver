import { BULLSEYE_DEFAULT_UI_WEIGHTS } from '@/components/bullseye/bullseyeWeightUtils'
import type { BullseyeDefaultChart } from '@quiver/types'
import type { BullseyeConfig } from '@/components/bullseye/BullseyeConfigControls'

export function chartToConfig(chart: BullseyeDefaultChart): BullseyeConfig {
  return {
    rings: chart.rings,
    breakpoints: [...chart.breakpoints],
    weights: { ...BULLSEYE_DEFAULT_UI_WEIGHTS },
  }
}
