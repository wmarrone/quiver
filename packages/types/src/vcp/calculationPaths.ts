/**
 * Registry of VCP equilibrium calculation paths (for prototyping / comparison).
 */

export type VcpCalculationPathStatus = 'implemented' | 'scaffold'

export type VcpCalculationPathId = 'equilibrium-reward' | 'full-model' | 'trajectory'

export interface VcpCalculationPathDefinition {
  id: VcpCalculationPathId
  label: string
  status: VcpCalculationPathStatus
}

export const VCP_CALCULATION_PATHS: readonly VcpCalculationPathDefinition[] = [
  {
    id: 'equilibrium-reward',
    label: 'Equilibrium reward (R*)',
    status: 'implemented',
  },
  {
    id: 'full-model',
    label: 'Full model (PDF closed form)',
    status: 'implemented',
  },
  {
    id: 'trajectory',
    label: '12-month trajectory',
    status: 'implemented',
  },
] as const
