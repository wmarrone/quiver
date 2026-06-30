/** Display copy for clinic persona results (non-proprietary — no scoring weights). */

export type PersonaKey =
  | 'benefit_closer'
  | 'generalist'
  | 'premium_seller'
  | 'tripp'
  | 'purist'
  | 'confident_educator'
  | 'survivalist'

export type AxisKey = 'clinical' | 'value' | 'demand' | 'operating' | 'payer' | 'capacity'

export type PersonaDisplay = {
  key: PersonaKey
  name: string
  symbol: string
  /** Design-system color token (CSS var) used for this persona's identity accent. */
  colorVar: string
  original: string
  tagline: string
  summary: string
  whatsTrue: string[]
  hiddenRisk: string
  growthMoves: string[]
  arrowFocus: string[]
}

export type AxisDisplay = {
  key: AxisKey
  title: string
  lowLabel: string
  highLabel: string
  lowDesc: string
  midDesc: string
  highDesc: string
}

export const PERSONA_DISPLAY: Record<PersonaKey, PersonaDisplay> = {
  benefit_closer: {
    key: 'benefit_closer',
    name: 'Benefit Closer',
    symbol: '🟠',
    colorVar: 'var(--color-chart-9)',
    original: 'TPA Model',
    tagline: '"The key to great value is price."',
    summary: 'High volume. Low value capture.',
    whatsTrue: [
      'High close rate, benefit-led selling',
      'Revenue constrained by TPA economics',
      'Throughput prioritized over value',
      'Minimal pricing control',
    ],
    hiddenRisk: "You're working hard but not capturing value.",
    growthMoves: [
      'Introduce structured private pay tiers',
      'Add service plans',
      'Shift from benefit-selling to outcome-driven care',
    ],
    arrowFocus: [
      'Shift from benefit-based selling to outcome-based care using Bullseye PRN',
      'Introduce service plans',
      'Introduce structured private pay to increase value per patient',
    ],
  },
  generalist: {
    key: 'generalist',
    name: 'Generalist Pleaser',
    symbol: '🟡',
    colorVar: 'var(--color-chart-4)',
    original: 'Keep Everyone Happy',
    tagline: '"I need flexibility to take the best care of every patient."',
    summary: 'Everything for everyone. Nothing optimized.',
    whatsTrue: [
      'Broad offering across OEMs and price points',
      'Decisions made to preserve flexibility',
      'Inconsistent pricing',
      'No clear clinical or commercial differential',
    ],
    hiddenRisk: 'Lack of focus creates inefficiency everywhere.',
    growthMoves: [
      'Narrow offering',
      'Standardize pricing & packages',
      'Align decisions through a system (VCP + Blade)',
    ],
    arrowFocus: [
      'Simplify offerings and standardize care using Bullseye',
      'Align pricing and decisions through VCP',
      'Reduce variability with Blade systems',
    ],
  },
  premium_seller: {
    key: 'premium_seller',
    name: 'Premium Seller',
    symbol: '🔵',
    colorVar: 'var(--color-chart-5)',
    original: 'OEM ASP Model',
    tagline: '"My service is high-worth and high-value."',
    summary: 'Sales strength. Growth weakness.',
    whatsTrue: [
      'Strong closer with premium positioning',
      'High ASP, private pay heavy',
      'Limited new patient flow',
      'Growth constrained by weak funnel',
    ],
    hiddenRisk: "You're priced for growth, but not built for scale.",
    growthMoves: [
      'Build marketing engine',
      'Clarify differentiation (Care focus)',
      'Add scalable growth channels to feed the funnel',
    ],
    arrowFocus: [
      'Validate premium positioning with Bullseye and Care Reports',
      'Increase patient flow through VCP',
      'Support growth with repeatable Blade processes',
    ],
  },
  tripp: {
    key: 'tripp',
    name: 'Efficient Pragmatist',
    symbol: '🟢',
    colorVar: 'var(--color-chart-7)',
    original: 'Tripp Model',
    tagline: '"I fit what works at a fair price."',
    summary: 'Intentional, repeatable simplicity.',
    whatsTrue: [
      'Highly efficient, high volume model',
      'Low COGS, strong margin control',
      'Simplified clinical approach',
      'Works well in low competition areas',
    ],
    hiddenRisk: 'Capacity becomes your ceiling.',
    growthMoves: [
      'Expand capacity (techs, automation)',
      'Protect provider throughput',
      'Layer Bullseye for consistency at scale',
    ],
    arrowFocus: [
      'Protect and scale efficiency using Blade',
      'Increase capacity and throughput',
      'Use Bullseye to ensure consistent fit-to-target outcomes',
    ],
  },
  purist: {
    key: 'purist',
    name: 'Clinical Purist',
    symbol: '🟣',
    colorVar: 'var(--color-chart-6)',
    original: 'Medical / Insurance Model',
    tagline: '"I am a doctor. I want to be treated like one."',
    summary: 'Care-first. Referral-driven.',
    whatsTrue: [
      'Strong diagnostics and clinical credibility',
      'Referral-driven patient flow',
      'High trust, low marketing dependence',
      'Treatment not always fully captured',
    ],
    hiddenRisk: 'Growth is limited by referrals and capacity.',
    growthMoves: [
      'Expand beyond referral funnel',
      'Connect diagnostics to treatment',
      'Capture more value from existing patients',
    ],
    arrowFocus: [
      'Connect diagnostics to treatment using Bullseye',
      'Expand patient growth beyond referrals with VCP',
      'Strengthen reimbursement and sustainability through Blade',
    ],
  },
  confident_educator: {
    key: 'confident_educator',
    name: 'Confident Educator',
    symbol: '⚪',
    colorVar: 'var(--color-muted-foreground)',
    original: 'Social Media Star',
    tagline: '"I believe strongly in my model. I\'m transparent about why."',
    summary: 'Conviction in reporting.',
    whatsTrue: [
      'Understands business and clinical sides',
      'Transparent with patients and team',
      'Variation of KPIs because of customized regional adjustments',
    ],
    hiddenRisk: 'Model is strong but not repeatable.',
    growthMoves: [
      'Translate knowledge into systems',
      'Standardize decision-making',
      'Reduce variability',
    ],
    arrowFocus: [
      'Translate tribal knowledge into repeatable systems',
      'Standardize decision-making across providers',
      'Reduce KPI variability through documented playbooks',
    ],
  },
  survivalist: {
    key: 'survivalist',
    name: 'Survivalist',
    symbol: '🔴',
    colorVar: 'var(--color-destructive)',
    original: 'Distressed Lossmaker',
    tagline: '"I\'m doing the best I can with what I have."',
    summary: 'No system. No signal.',
    whatsTrue: [
      'Reactive, day-to-day operations',
      'No consistent pricing or workflow',
      'Limited visibility into performance',
      'Outcomes vary by provider',
    ],
    hiddenRisk: 'Operating without a system, so performance is unpredictable.',
    growthMoves: [
      'Establish basic operating system',
      'Define pricing & workflow',
      'Introduce KPI tracking and visibility',
    ],
    arrowFocus: [
      'Establish a basic operating cadence',
      'Define pricing logic and visit workflow',
      'Introduce baseline KPI visibility',
    ],
  },
}

export const AXIS_DISPLAY: AxisDisplay[] = [
  {
    key: 'clinical',
    title: 'Clinical Philosophy',
    lowLabel: 'Intuition-driven',
    highLabel: 'Standardized & data-driven',
    lowDesc: 'Provider judgment, inconsistent fitting',
    midDesc: 'Some structure',
    highDesc: 'Bullseye-ready',
  },
  {
    key: 'value',
    title: 'Value Model',
    lowLabel: 'Efficiency / Throughput',
    highLabel: 'Premium / Value',
    lowDesc: 'Price-sensitive, lower ASP',
    midDesc: 'Inconsistent structure',
    highDesc: 'Premium pricing, value-based positioning',
  },
  {
    key: 'demand',
    title: 'Demand Engine',
    lowLabel: 'Referral / Reputation',
    highLabel: 'Marketing-led',
    lowDesc: 'Reputation-led growth',
    midDesc: 'Mix of inbound and outbound',
    highDesc: 'Proactive growth engine',
  },
  {
    key: 'operating',
    title: 'Operating Model',
    lowLabel: 'Flexible / Loose',
    highLabel: 'System-driven',
    lowDesc: 'Provider-dependent, inconsistent',
    midDesc: 'Some processes in place',
    highDesc: 'Repeatable, KPI-managed',
  },
  {
    key: 'payer',
    title: 'Payer Strategy',
    lowLabel: 'TPA / Insurance',
    highLabel: 'Private Pay',
    lowDesc: 'Volume-driven',
    midDesc: 'Mixed mix',
    highDesc: 'Margin-driven',
  },
  {
    key: 'capacity',
    title: 'Capacity Model',
    lowLabel: 'High-touch',
    highLabel: 'High-throughput',
    lowDesc: 'Longer visits, provider-heavy',
    midDesc: 'Mix of throughput and time',
    highDesc: 'Optimized scheduling, team leverage',
  },
]

export const LIKERT_LABELS = [
  'Strongly disagree',
  'Disagree',
  'Neutral',
  'Agree',
  'Strongly agree',
] as const

export function isPersonaKey(value: string): value is PersonaKey {
  return value in PERSONA_DISPLAY
}
