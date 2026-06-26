import type { VcpEquilibriumHelpSection } from '@/components/vcp/vcpEquilibriumHelpContent'
import { VCP_EQUILIBRIUM_REQUIRED_INPUTS } from '@/components/vcp/vcpEquilibriumHelpContent'

export const VCP_TRAJECTORY_FORMULAS = `Each month m = 1 … 12:

  N_E(0) = ACTIVE DATABASE (default 0 if blank)
  timeExisting = N_E · t_E
  remaining = max(0, κ − timeExisting)
  newSeen = min(ν, remaining / [h·t_h + (1−h)·t_nh])
  newSold = newSeen · h

  newRevenue = newSold · a
  existingRevenue = N_E · (1 − d) · r · a
  totalRevenue = newRevenue + existingRevenue

  N_E(m+1) = N_E(m) · (1 − d) + newSold

Converges toward full-model equilibrium N_E* = N_N* · h / d.`

const TRAJECTORY_EXTRA_INPUT: VcpEquilibriumHelpSection = {
  id: 'trajectory-seed-input',
  heading: 'Seed input',
  paragraphs: [
    'ACTIVE DATABASE is the only grid field unique to the trajectory path. It sets the starting active database at month 1. If blank, the model starts at zero and builds the database over 12 months.',
  ],
  table: [
    {
      label: 'ACTIVE DATABASE',
      description: 'Count of patients in your active database at the start of month 1.',
      detail: 'Patient count · defaults to 0',
    },
  ],
}

export const VCP_TRAJECTORY_HELP_SECTIONS: readonly VcpEquilibriumHelpSection[] = [
  {
    id: 'what-is-trajectory',
    heading: 'What is the trajectory?',
    paragraphs: [
      'The trajectory simulates a 12-month path toward equilibrium. Each month, existing patients consume capacity first; leftover hours (bounded by AV NEW) go to new patients. The active database updates via the PDF recursion N_E(next) = N_E · (1 − d) + newSold.',
      'This is the path to the endpoint the full model computes in one step. Changing ACTIVE DATABASE shifts the curve — that field finally matters here.',
    ],
  },
  {
    id: 'vs-full-model',
    heading: 'How it differs from the full model',
    paragraphs: [
      'The full model answers “where would we land if these conditions held forever?” The trajectory answers “starting from my active database today, how do I get there over the next year?”',
      'Regime and critical threshold labels still come from the steady-state full model. Month 12 active database and revenue are where the simulated path ends; equilibrium active database is the full-model target for comparison.',
    ],
  },
  {
    id: 'inputs',
    heading: 'Inputs',
    paragraphs: ['Uses the nine equilibrium inputs plus ACTIVE DATABASE as the month-1 seed.'],
    table: [...VCP_EQUILIBRIUM_REQUIRED_INPUTS],
  },
  TRAJECTORY_EXTRA_INPUT,
  {
    id: 'outputs',
    heading: 'What the card shows',
    paragraphs: [
      'Start active database is your ACTIVE DATABASE input. Month 12 active database is the count after the 12th recursion step. Active database trend compares start vs month 12 (Growing, Shrinking, or Stable). Month 12 revenue is total revenue in the final simulated month.',
      'Use the chart button to see monthly revenue (solid line) and active database at the start of each month (dashed line) from M1 through M12.',
    ],
  },
  {
    id: 'formulas',
    heading: 'Formulas',
    paragraphs: [
      'Same symbols as the full model, plus N_E(0) from ACTIVE DATABASE. Revenue uses the same (1 − d) survival convention on existing repurchase.',
    ],
    formula: VCP_TRAJECTORY_FORMULAS,
  },
  {
    id: 'assumptions',
    heading: 'Assumptions and limits',
    paragraphs: [
      'Fixed 12 monthly periods; parameters do not change month to month.',
      'Existing patients are served first each month — they can squeeze new-patient volume when the active database is large.',
      'Prototype comparison path — calculator only, not persisted.',
    ],
  },
]
