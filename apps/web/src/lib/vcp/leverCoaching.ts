import type { ArchimedesLeverKey } from '@quiver/types'

/** Slider advice. Definitions stay in the registry; this text does not. */
export const LEVER_COACHING: Partial<Record<ArchimedesLeverKey, string>> = {
  availNew:
    'Usually the easiest lever to grow — but adds nothing if the provider is already fully booked.',
  tpaNew:
    'Excluded from the lever ranking because "more TPA volume" can help or hurt — test it with a scenario tab.',
  availableHours: 'Raising this usually means hiring or extending schedules.',
  closeRate: 'Usually the hardest lever to move.',
  tpaFitFee: 'Typically $400–$1,300, around $650 on average.',
  tpaCloseRate: 'Often higher than the private close rate because funding is already in place.',
  repurchaseRate: 'Typically around the 4-year mark.',
  declineRate: 'Lower is better. Choose whether this rate is per year or per month.',
  timeOnExisting: 'Lower frees capacity but may hurt retention. Recommended minimum is 30 min/yr.',
  tpaTimeHelped:
    'Set it equal to a private fitting for a same-care model, or lower to model a minimized TPA service.',
  activeDatabase:
    'Hard to set directly — it is largely an OUTPUT of the other levers over time. Use it as a starting point.',
}
