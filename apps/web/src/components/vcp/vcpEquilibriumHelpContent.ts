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

export const VCP_EQUILIBRIUM_REQUIRED_INPUTS: readonly VcpEquilibriumHelpTableRow[] = [
  {
    label: 'AV NEW ACT',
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
    detail: 'Minutes per visit',
  },
  {
    label: 'TIME NEW NOT HELPED',
    description: 'Average minutes spent with new patients who did not receive help.',
    detail: 'Minutes per visit',
  },
  {
    label: 'TIME ON EXISTING',
    description: 'Average minutes spent with existing patients per visit.',
    detail: 'Minutes per visit',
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
    label: 'REP',
    description: 'Percentage of existing patients who repurchase in a month.',
    detail: '0–100%',
  },
]

export const VCP_EQUILIBRIUM_TECHNICAL_MAPPING: readonly VcpEquilibriumHelpTechnicalRow[] = [
  {
    symbol: 'ν',
    meaning: 'Available new customers per period',
    vcpField: 'AV NEW ACT',
    transform: 'As-is (per month)',
  },
  {
    symbol: 'κ',
    meaning: 'Time capacity per period',
    vcpField: 'AVAILABLE HOURS',
    transform: 'Hours per month',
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
    vcpField: 'REP × ATP',
    transform: '(Repurchase % ÷ 100) × ATP',
  },
]

export const VCP_EQUILIBRIUM_FORMULAS = `ν̃ = (ρ_E × κ) / (ρ_E × τ_N + ρ_N × τ_E)

If ν ≥ ν̃ (capacity-bound):
  R* = (ρ_N × κ × (r_N × ρ_E + r_E)) / (ρ_E × τ_N + ρ_N × τ_E)

If ν < ν̃ (demand-bound):
  R* = ρ_N × ν × (r_N + r_E / ρ_E)

Annual revenue (DA VINCI) = R* × 12
Revenue / hour = annual revenue / (hoursAvailable × 12)`

export const VCP_EQUILIBRIUM_HELP_SECTIONS: readonly VcpEquilibriumHelpSection[] = [
  {
    id: 'what-is-da-vinci',
    heading: 'What is DA VINCI?',
    paragraphs: [
      'DA VINCI is the equilibrium revenue projection — a steady-state estimate of how much revenue your practice can sustain when you balance time between winning new patients and caring for your existing patient book.',
      'It is a model output from the numbers you enter, not a forecast guarantee. Think of it as answering: "If these operating conditions held steady, what revenue rate would the practice settle into?"',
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
    id: 'what-you-enter',
    heading: 'What you enter',
    paragraphs: [
      'Enter all nine Actual values below. The calculator treats them as monthly figures. Use the Load sample data button in the header to fill realistic example values and see the model run immediately.',
      'Goals are optional targets for comparison; they do not change the DA VINCI projection.',
    ],
    table: [...VCP_EQUILIBRIUM_REQUIRED_INPUTS],
  },
  {
    id: 'what-you-get',
    heading: 'What you get',
    paragraphs: [
      'Only Revenue and Revenue / Hour show a DA VINCI (projected) value. All other cards stay as — until we add more derivations.',
      'Monthly equilibrium revenue R* is annualized (× 12) for the Revenue card. Revenue / Hour divides that annual figure by your annual available hours.',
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
    formula: VCP_EQUILIBRIUM_FORMULAS,
  },
  {
    id: 'assumptions',
    heading: 'Assumptions and limits',
    paragraphs: [
      'All equilibrium inputs are interpreted as monthly values. This is a closed-form steady-state model, not the legacy 12-month Equilibrium simulation.',
      'Mappings from VCP cards to model parameters are best-guess approximations. The VCP Planner does not yet compute DA VINCI from org actuals.',
      'DA VINCI updates live as you type. Until all required Actual fields are filled, projected revenue stays as —.',
    ],
  },
]
