import type { VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS } from '@quiver/types'
import { VCP_METRIC_DEFINITION_BY_FIELD, type VcpMetricField } from '@quiver/types'

export type VcpEquilibriumHelpVariant = 'calculator' | 'planner'

export type VcpEquilibriumHelpTableRow = {
  label: string
  description: string
  detail?: string
}

export type VcpEquilibriumHelpTechnicalRow = {
  symbol: string
  meaning: string
  vcpField: string
  transform: string
}

export type VcpEquilibriumHelpSection =
  | { id: string; heading: string; paragraphs: string[] }
  | { id: string; heading: string; paragraphs: string[]; table: VcpEquilibriumHelpTableRow[] }
  | {
      id: string
      heading: string
      paragraphs: string[]
      technicalTable: VcpEquilibriumHelpTechnicalRow[]
    }
  | { id: string; heading: string; paragraphs: string[]; formula: string }

const EQUILIBRIUM_FIELD_LABELS: Record<
  (typeof VCP_EQUILIBRIUM_REQUIRED_ACTUAL_FIELDS)[number],
  string
> = {
  availableNewPatientCount: 'AV NEW',
  hoursAvailable: 'AVAILABLE HOURS',
  minutesSpentNewHelped: 'TIME NEW HELPED',
  minutesSpentNewNotHelped: 'TIME NEW NOT HELPED',
  minutesSpentExisting: 'TIME ON EXISTING',
  closeRate: 'CLOSE',
  activeDatabaseDeclineRate: 'DECLINE',
  averageTransactionPrice: 'ATP',
  repurchaseRate: 'REPURCHASE',
}

export function equilibriumRequiredFieldLabel(field: VcpMetricField): string {
  if (field in EQUILIBRIUM_FIELD_LABELS) {
    return EQUILIBRIUM_FIELD_LABELS[field as keyof typeof EQUILIBRIUM_FIELD_LABELS]
  }
  return VCP_METRIC_DEFINITION_BY_FIELD[field].label
}

export const VCP_EQUILIBRIUM_REQUIRED_INPUTS: readonly VcpEquilibriumHelpTableRow[] = [
  {
    label: 'AV NEW',
    description: 'How many new patient opportunities you have each month.',
    detail: 'Monthly count',
  },
  {
    label: 'AVAILABLE HOURS',
    description: 'Provider hours available for patient care each month.',
    detail: 'Hours per month',
  },
  {
    label: 'TIME NEW HELPED',
    description: 'Average minutes spent with new patients who received help.',
    detail: 'Hours and minutes (15-min increments on Calculator)',
  },
  {
    label: 'TIME NEW NOT HELPED',
    description: 'Average minutes spent with new patients who did not receive help.',
    detail: 'Hours and minutes (15-min increments on Calculator)',
  },
  {
    label: 'TIME ON EXISTING',
    description: 'Average minutes spent with existing patients per visit.',
    detail: 'Hours and minutes (15-min increments on Calculator)',
  },
  {
    label: 'CLOSE',
    description: 'Percentage of new patient opportunities that close to a sale.',
    detail: '0–100%',
  },
  {
    label: 'DECLINE',
    description: 'Monthly rate at which patients leave your active database.',
    detail: '0–100%',
  },
  {
    label: 'ATP',
    description: 'Average transaction price for a hearing-aid sale.',
    detail: 'Dollars',
  },
  {
    label: 'REPURCHASE',
    description: 'Percentage of existing patients who repurchase in a month.',
    detail: '0–100%',
  },
]

const VCP_EQUILIBRIUM_PLANNER_INPUT_ROWS: readonly VcpEquilibriumHelpTableRow[] =
  VCP_EQUILIBRIUM_REQUIRED_INPUTS.map((row) => {
    const source = 'Org-hydrated when available'
    if (row.label === 'AV NEW') {
      return {
        ...row,
        description: 'Total new patient opportunities over the selected T3/T12 window.',
        detail: 'Window total · Org-hydrated when available',
      }
    }
    if (row.label === 'AVAILABLE HOURS') {
      return {
        ...row,
        description: 'Sum of provider hours over the selected T3/T12 window.',
        detail: 'Window sum · Org-hydrated when available',
      }
    }
    if (row.label === 'REPURCHASE') {
      return {
        ...row,
        description: 'Percent of repurchase cohort opportunities that convert to a HAID sale.',
        detail: '0–100% · Org-hydrated when available',
      }
    }
    return {
      ...row,
      detail: row.detail ? `${row.detail} · ${source}` : source,
    }
  })

export const VCP_EQUILIBRIUM_TECHNICAL_MAPPING: readonly VcpEquilibriumHelpTechnicalRow[] = [
  {
    symbol: 'ν',
    meaning: 'Available new customers per period',
    vcpField: 'AV NEW',
    transform: 'As-is (per month)',
  },
  {
    symbol: 'κ',
    meaning: 'Time capacity per period',
    vcpField: 'AVAILABLE HOURS',
    transform: 'Hours per month (planner: window sum ÷ months)',
  },
  {
    symbol: 'τ_N',
    meaning: 'Time spent per new customer',
    vcpField: 'TIME NEW HELPED + TIME NEW NOT HELPED + CLOSE',
    transform: 'Weighted minutes → hours',
  },
  {
    symbol: 'τ_E',
    meaning: 'Time spent per existing customer per period',
    vcpField: 'TIME ON EXISTING',
    transform: 'Minutes → hours (÷ 60)',
  },
  {
    symbol: 'ρ_N',
    meaning: 'Fraction of new customers converted per period',
    vcpField: 'CLOSE',
    transform: 'Percentage → fraction (÷ 100)',
  },
  {
    symbol: 'ρ_E',
    meaning: 'Fraction of existing customers lost per period',
    vcpField: 'DECLINE',
    transform: 'Percentage → fraction (÷ 100)',
  },
  {
    symbol: 'r_N',
    meaning: 'Reward for each converted new customer',
    vcpField: 'ATP',
    transform: 'Dollars',
  },
  {
    symbol: 'r_E',
    meaning: 'Reward for each existing customer per period',
    vcpField: 'REPURCHASE × ATP',
    transform: '(Repurchase % ÷ 100) × ATP',
  },
]

export const VCP_EQUILIBRIUM_FORMULAS_CALCULATOR = `ν̃ = (ρ_E × κ) / (ρ_E × τ_N + ρ_N × τ_E)

If ν ≥ ν̃ (capacity-bound):
  R* = (ρ_N × κ × (r_N × ρ_E + r_E)) / (ρ_E × τ_N + ρ_N × τ_E)

If ν < ν̃ (demand-bound):
  R* = ρ_N × ν × (r_N + r_E / ρ_E)

Annual revenue = R* × 12
Revenue / hour = annual revenue / (hoursAvailable × 12)`

export const VCP_EQUILIBRIUM_FORMULAS_PLANNER = `ν̃ = (ρ_E × κ) / (ρ_E × τ_N + ρ_N × τ_E)

If ν ≥ ν̃ (capacity-bound):
  R* = (ρ_N × κ × (r_N × ρ_E + r_E)) / (ρ_E × τ_N + ρ_N × τ_E)

If ν < ν̃ (demand-bound):
  R* = ρ_N × ν × (r_N + r_E / ρ_E)

Planner: κ and ν use monthly rates (window sum ÷ months for hours and AV NEW)
Window revenue = R* × windowMonths   (3 for T3, 12 for T12)
Annual revenue = R* × 12
Revenue / hour = window revenue / hoursWindowSum`

/** @deprecated Use VCP_EQUILIBRIUM_FORMULAS_CALCULATOR */
export const VCP_EQUILIBRIUM_FORMULAS = VCP_EQUILIBRIUM_FORMULAS_CALCULATOR

const SHARED_SECTIONS: readonly VcpEquilibriumHelpSection[] = [
  {
    id: 'what-is-equilibrium',
    heading: 'What is the equilibrium model?',
    paragraphs: [
      'The equilibrium model estimates a best-case revenue level your practice could sustain when you balance time between winning new patients and caring for your existing patient book.',
      'It is a model output from the numbers you enter, not a forecast guarantee. Think of it as answering: "If these operating conditions held steady, what revenue rate would the practice settle into?"',
      'This is separate from the Potential (DA VINCI) column on each card, which will show how similar clinics perform once that dataset is available.',
    ],
  },
  {
    id: 'how-it-works',
    heading: 'How it works',
    paragraphs: [
      'Provider time is limited. Each month, new patients show up and existing patients need follow-up. Each type of visit takes a different amount of time and produces different revenue.',
      'The model finds the equilibrium — the revenue level where those forces balance out. There are two situations:',
      'Capacity-bound: You have more new patient demand than time. Revenue is limited by available hours — you are "full."',
      'Demand-bound: You have spare capacity. Revenue scales with how many new patients actually show up — time is not the bottleneck.',
    ],
  },
  {
    id: 'what-you-get',
    heading: 'What you get',
    paragraphs: [
      'In the Calculator, Revenue and Revenue / Hour show the equilibrium best-case estimate on each card. The Potential (DA VINCI) footer stays as — until the comparable-clinic dataset is available.',
      'Monthly equilibrium revenue R* is annualized (× 12) for the Revenue card. Revenue / Hour divides that annual figure by your annual available hours.',
      'The equilibrium summary panel shows regime, critical threshold, monthly R*, and annual revenue.',
    ],
  },
  {
    id: 'technical-reference',
    heading: 'Technical reference',
    paragraphs: [
      'Symbols and VCP field mapping used by the implementation. Time on new patients (τ_N) is a close-rate-weighted blend of TIME NEW HELPED and TIME NEW NOT HELPED, converted from minutes to hours.',
      'Existing-patient reward (r_E) is estimated as repurchase rate × average transaction price per month.',
    ],
    technicalTable: [...VCP_EQUILIBRIUM_TECHNICAL_MAPPING],
  },
  {
    id: 'formulas',
    heading: 'Formulas',
    paragraphs: [
      'Critical threshold ν̃ marks where the practice switches from demand-bound to capacity-bound. Equilibrium reward R* uses the branch that applies.',
    ],
    formula: VCP_EQUILIBRIUM_FORMULAS_CALCULATOR,
  },
]

export function getVcpEquilibriumHelpSections(
  variant: VcpEquilibriumHelpVariant,
): readonly VcpEquilibriumHelpSection[] {
  const whatYouEnter: VcpEquilibriumHelpSection =
    variant === 'calculator'
      ? {
          id: 'what-you-enter',
          heading: 'What you enter',
          paragraphs: [
            'Enter all nine equilibrium inputs below. The calculator treats them as monthly figures. Use the Load sample data button in the header to fill realistic example values and see the model run immediately.',
            'Goals are optional targets for comparison; they do not change the equilibrium estimate.',
          ],
          table: [...VCP_EQUILIBRIUM_REQUIRED_INPUTS],
        }
      : {
          id: 'what-you-enter',
          heading: 'What you enter',
          paragraphs: [
            'The equilibrium model uses the same T3/T12 window as the rest of the Planner. Equilibrium inputs are org-hydrated when data exists for your window; any card that shows — becomes editable so you can enter a planning assumption.',
            'AV NEW is a window total (like hours and revenue), not a monthly figure. The model converts window sums to monthly rates internally. Repurchase is a window conversion rate (0–100%).',
            'Goals are optional targets for comparison; they do not change the equilibrium estimate and are session-only until plan persistence ships.',
          ],
          table: [...VCP_EQUILIBRIUM_PLANNER_INPUT_ROWS],
        }

  const whatYouGet: VcpEquilibriumHelpSection =
    variant === 'calculator'
      ? SHARED_SECTIONS[2]!
      : {
          id: 'what-you-get',
          heading: 'What you get',
          paragraphs: [
            'The equilibrium summary panel shows regime, critical threshold, monthly R*, window revenue, annual revenue, and revenue / hour for your selected T3 or T12 window.',
            'Revenue and Revenue / Hour cards show hydrated invoice revenue on the main value. The Potential (DA VINCI) footer stays as — until the comparable-clinic dataset is available.',
            'Equilibrium estimates appear in the summary panel and help sheet, not on the revenue cards.',
          ],
        }

  const formulas: VcpEquilibriumHelpSection =
    variant === 'calculator'
      ? SHARED_SECTIONS[4]!
      : {
          id: 'formulas',
          heading: 'Formulas',
          paragraphs: [
            'Critical threshold ν̃ marks where the practice switches from demand-bound to capacity-bound. Equilibrium reward R* uses the branch that applies.',
          ],
          formula: VCP_EQUILIBRIUM_FORMULAS_PLANNER,
        }

  const technicalReference: VcpEquilibriumHelpSection =
    variant === 'calculator'
      ? SHARED_SECTIONS[3]!
      : {
          id: 'technical-reference',
          heading: 'Technical reference',
          paragraphs: [
            'Symbols and VCP field mapping used by the implementation. On Planner, ν and κ are monthly rates derived from window totals (÷ 3 or ÷ 12).',
            'Time on new patients (τ_N) is a close-rate-weighted blend of TIME NEW HELPED and TIME NEW NOT HELPED, converted from minutes to hours.',
          ],
          technicalTable: VCP_EQUILIBRIUM_TECHNICAL_MAPPING.map((row) =>
            row.symbol === 'ν' ? { ...row, transform: 'Window total ÷ months (planner)' } : row,
          ),
        }

  const assumptions: VcpEquilibriumHelpSection = {
    id: 'assumptions',
    heading: 'Assumptions and limits',
    paragraphs:
      variant === 'calculator'
        ? [
            'All equilibrium inputs are interpreted as monthly values. This is a closed-form steady-state model, not the legacy 12-month Equilibrium simulation.',
            'Mappings from VCP cards to model parameters are best-guess approximations.',
            'The equilibrium estimate updates live as you type. Until all required inputs are filled, revenue stays as —.',
          ]
        : [
            'The steady-state model runs on monthly rates; window-sum fields (AVAILABLE HOURS, AV NEW) are divided by 3 or 12 before evaluation. Equilibrium outputs are scaled back to the selected window.',
            'Switching T3/T12 changes org-hydrated data, the normalization divisor, and the equilibrium revenue scale. This is not the legacy 12-month Equilibrium simulation.',
            'Goal values are session-only and not saved. The equilibrium estimate stays as — until all nine equilibrium inputs are present (org-hydrated or manually entered where org data is unavailable).',
          ],
  }

  return [
    SHARED_SECTIONS[0]!,
    SHARED_SECTIONS[1]!,
    whatYouEnter,
    whatYouGet,
    technicalReference,
    formulas,
    assumptions,
  ]
}

/** @deprecated Use getVcpEquilibriumHelpSections('calculator') */
export const VCP_EQUILIBRIUM_HELP_SECTIONS = getVcpEquilibriumHelpSections('calculator')
