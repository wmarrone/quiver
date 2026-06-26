import type { VcpEquilibriumHelpSection } from '@/components/vcp/vcpEquilibriumHelpContent'
import { VCP_EQUILIBRIUM_REQUIRED_INPUTS } from '@/components/vcp/vcpEquilibriumHelpContent'

export const VCP_FULL_MODEL_FORMULAS = `Equilibrium condition: N_E · d = N_N · h

Ñ_N = κ / [ h·t_h + (1−h)·t_nh + (h/d)·t_E ]
N_N = min(ν, Ñ_N)
N_E = N_N · h / d

newRevenue = N_N · h · a
existingRevenue = N_E · (1 − d) · r · a
monthlyRevenue = newRevenue + existingRevenue

fractionTimeNew = timeOnNew / (timeOnNew + timeOnExisting)
fractionRevenueNew = newRevenue / monthlyRevenue`

export const VCP_FULL_MODEL_HELP_SECTIONS: readonly VcpEquilibriumHelpSection[] = [
  {
    id: 'what-is-full-model',
    heading: 'What is the full model?',
    paragraphs: [
      'The full model is a closed-form steady-state snapshot derived from the Clinic Equilibrium PDF. It uses the same nine calculator inputs as the equilibrium reward (R*) card, but keeps new-patient time split into helped vs not-helped and applies a (1 − d) survival factor on existing-patient repurchase revenue.',
      'Unlike the R* card, it also reports equilibrium patient counts, time mix, revenue mix, and dollars per hour by segment. It does not use your ACTIVE DATABASE count — existing patients are computed from the equilibrium balance, not read from the grid.',
    ],
  },
  {
    id: 'vs-equilibrium-reward',
    heading: 'How it differs from the R* card',
    paragraphs: [
      'Both cards share the same regime and critical threshold (ν̃). Revenue diverges because existing-patient reward here uses N_E · (1 − d) · r · a instead of folding repurchase into a single r_E term without survival.',
      'Patient counts and time allocation are unique to this card. Use it when you want the richer PDF-style breakdown; use R* when you want the compact reward kernel the planner originally shipped with.',
    ],
  },
  {
    id: 'inputs',
    heading: 'Inputs',
    paragraphs: [
      'Uses the same nine equilibrium inputs as the R* card. ACTIVE DATABASE is not an input to this model.',
    ],
    table: [...VCP_EQUILIBRIUM_REQUIRED_INPUTS],
  },
  {
    id: 'outputs',
    heading: 'What the card shows',
    paragraphs: [
      'Regime and critical threshold match the R* card. New and existing patients are the steady-state counts at equilibrium. Monthly and annual revenue use the (1 − d) repurchase convention. Open help for the full output table including time and revenue mix.',
    ],
  },
  {
    id: 'formulas',
    heading: 'Formulas',
    paragraphs: [
      'Symbols: ν = AV NEW, κ = AVAILABLE HOURS, t_h / t_nh = TIME NEW HELPED / NOT HELPED (hours), t_E = TIME ON EXISTING, h = CLOSE, d = DECLINE, a = ATP, r = REPURCHASE.',
    ],
    formula: VCP_FULL_MODEL_FORMULAS,
  },
  {
    id: 'assumptions',
    heading: 'Assumptions and limits',
    paragraphs: [
      'Monthly steady state — no path over time. Book size is derived, not seeded from ACTIVE DATABASE.',
      'No patient age cohorts; decline and repurchase are constant rates on an aggregate book.',
      'Prototype comparison path — not persisted and not used on the Planner yet.',
    ],
  },
]
