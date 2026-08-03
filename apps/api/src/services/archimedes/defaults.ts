import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_LEVER_GROUPS,
  type ArchimedesInputs,
  type ArchimedesLeverKey,
  type ArchimedesMetaResponse,
} from '@quiver/types'

export const DEFAULT_DIFFICULTY: Record<ArchimedesLeverKey, 1 | 2 | 3 | 4 | 5> = {
  availNew: 1,
  availableHours: 4,
  closeRate: 5,
  atp: 3,
  tpaNew: 2,
  tpaCloseRate: 5,
  tpaFitFee: 4,
  tpaAddlRevenue: 3,
  tpaTimeHelped: 2,
  repurchaseRate: 4,
  declineRate: 3,
  timeNewHelped: 3,
  timeNewNotHelped: 2,
  timeOnExisting: 2,
  activeDatabase: 5,
}

export const DEFAULT_INPUTS: ArchimedesInputs = {
  availNew: 25,
  availableHours: 160,
  /** Below availableHours so the Calculator opens showing free capacity to fill. */
  usedHours: 120,
  closeRate: 55,
  atp: 4800,
  repurchaseRate: 1.2,
  declineRate: 10,
  timeNewHelped: 180,
  timeNewNotHelped: 60,
  timeOnExisting: 45,
  activeDatabase: 1000,
  /** 1 = assume every database patient is seen once/year (legacy Calculator behavior). */
  existingSeenRate: 1,
  declineIsAnnual: true,
  tpaEnabled: true,
  tpaNew: 12,
  tpaCloseRate: 80,
  tpaFitFee: 650,
  tpaAddlRevenue: 150,
  tpaTimeHelped: 120,
}

export const DIFF_LABEL: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Very easy',
  2: 'Easy',
  3: 'Moderate',
  4: 'Hard',
  5: 'Very hard',
}

export function getArchimedesMeta(): ArchimedesMetaResponse {
  return {
    levers: [...ARCHIMEDES_LEVER_DEFINITIONS],
    groups: ARCHIMEDES_LEVER_GROUPS,
    defaults: { ...DEFAULT_INPUTS },
    defaultDifficulty: { ...DEFAULT_DIFFICULTY },
    diffLabels: { ...DIFF_LABEL },
  }
}
