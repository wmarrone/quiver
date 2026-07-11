import {
  ORG_TYPE_BY_KEY,
  ORG_TYPES_CREATABLE,
  type OrgTypeDefinition,
  type OrgTypeKey,
} from '@quiver/types'

export type OrgCreationScenarioId =
  | 'owned_clinic'
  | 'practice_group'
  | 'network_region'
  | 'partner_vendor'
  | 'investor'
  | 'franchise_program'
  | 'consulting_client'
  | 'advanced'

export type OrgCreationScenario = {
  id: OrgCreationScenarioId
  title: string
  summary: string
  /**
   * Org types allowed for this scenario (Select options).
   * Empty / omitted means all creatable types (Advanced only).
   */
  allowedTypeKeys: readonly OrgTypeKey[]
  /** Default selection within `allowedTypeKeys`. */
  recommendedTypeKey: OrgTypeKey | null
  /** When true, create the Network with `isPracticeGroup` set. */
  isPracticeGroup?: boolean
  followUps: readonly string[]
  useWhen: string
  dontUseWhen: string
}

export const ORG_CREATION_SCENARIOS: readonly OrgCreationScenario[] = [
  {
    id: 'owned_clinic',
    title: 'Owned clinic',
    summary: 'An Audiology or ENT practice under a Network portfolio.',
    allowedTypeKeys: ['aud_practice', 'ent_practice'],
    recommendedTypeKey: 'aud_practice',
    followUps: [
      'Add a Portfolio relationship from the owning Network to this practice.',
      'Bind EHR system / practice id when ready.',
      'Invite clinic staff; regional leads stay on the Network.',
    ],
    useWhen: 'One EHR practice instance that delivers care and holds PHI.',
    dontUseWhen: 'Merging retail, ENT, and consulting into one org for convenience.',
  },
  {
    id: 'practice_group',
    title: 'Practice group (multi-EHR)',
    summary:
      'One legal practice on multiple EHR instances — a Network flagged as a practice group.',
    allowedTypeKeys: ['network'],
    recommendedTypeKey: 'network',
    isPracticeGroup: true,
    followUps: [
      'Create each EHR instance as its own Aud/ENT practice org.',
      'Add Portfolio from this practice-group Network → each practice.',
      'Put owners / managers on this Network (not only on one practice).',
    ],
    useWhen:
      'One real-world practice business runs on more than one EHR vendor or instance and should be administered as one.',
    dontUseWhen:
      'An MSO / regional portfolio of many clinics — use Network or region instead (not a practice group).',
  },
  {
    id: 'network_region',
    title: 'Network or region',
    summary: 'MSO, regional tier, brand rollup, or ownership grouping of clinics.',
    allowedTypeKeys: ['network'],
    recommendedTypeKey: 'network',
    isPracticeGroup: false,
    followUps: [
      'Use Holding for parent → child Network tiers.',
      'Use Portfolio for Network → practice ownership.',
      'For one legal practice on multiple EHRs, use the Practice group scenario instead.',
    ],
    useWhen: 'Grouping practices for ownership, region, brand, or reporting.',
    dontUseWhen:
      'One legal practice spanning multiple EHR instances — use Practice group (multi-EHR).',
  },
  {
    id: 'partner_vendor',
    title: 'Partner vendor',
    summary: 'HR, RCM, facilities, or IT Support Service under contract.',
    allowedTypeKeys: ['support_service'],
    recommendedTypeKey: 'support_service',
    followUps: [
      'Add a Support Service relationship to the Network (or practice carve-out).',
      'Set HIPAA BA only when a real BAA covers PHI.',
      'Put vendor users in this org — not practice memberships.',
    ],
    useWhen: 'An external company operates under contract across the portfolio.',
    dontUseWhen: 'Giving partners home memberships inside clinics “for convenience.”',
  },
  {
    id: 'investor',
    title: 'Investor / PE fund',
    summary: 'Read-only portfolio visibility via Stakeholder edges.',
    allowedTypeKeys: ['investor'],
    recommendedTypeKey: 'investor',
    followUps: [
      'Add Stakeholder relationships to the Network (preferred) or practice.',
      'Invite investor users only into this Investor org.',
      'Expect no clinical / PHI tools on Stakeholder-only paths.',
    ],
    useWhen: 'A fund needs financial rollup visibility without operating clinics.',
    dontUseWhen: 'Expecting write admin or clinical access through Stakeholder.',
  },
  {
    id: 'franchise_program',
    title: 'Franchise program',
    summary: 'Brand / franchise oversight; edges always target a Network.',
    allowedTypeKeys: ['franchisor'],
    recommendedTypeKey: 'franchisor',
    followUps: [
      'Ensure a Network wraps member practices (Portfolio).',
      'Add Franchise from this Franchisor to that Network — never to a lone practice.',
    ],
    useWhen: 'Contractual brand oversight over a franchised network.',
    dontUseWhen: 'Pointing Franchise at an individual practice row.',
  },
  {
    id: 'consulting_client',
    title: 'Consulting client',
    summary: 'Client practice or network engaged by an internal Consulting Network.',
    allowedTypeKeys: ['aud_practice', 'ent_practice', 'network'],
    recommendedTypeKey: 'aud_practice',
    followUps: [
      'Create or reuse Arrow Consulting as its own internal Network.',
      'Link Consulting → client with Support Service (BA only if PHI).',
      'Analysts hold memberships on Consulting; act in the client via X-Org-Context.',
    ],
    useWhen: 'A client engagement needs a real org boundary (not a location under Arrow CE).',
    dontUseWhen: 'Collapsing the client into an Arrow practice location.',
  },
  {
    id: 'advanced',
    title: 'Advanced: pick type manually',
    summary: 'Skip the scenario and choose any creatable org type.',
    allowedTypeKeys: ORG_TYPES_CREATABLE.map((t) => t.key),
    recommendedTypeKey: null,
    followUps: [],
    useWhen: 'You already know the exact org type and follow-up edges.',
    dontUseWhen: 'You are unsure — pick a scenario above instead.',
  },
] as const

export function allowedTypesForScenario(
  scenario: OrgCreationScenario,
): readonly OrgTypeDefinition[] {
  if (scenario.id === 'advanced' || scenario.allowedTypeKeys.length === 0) {
    return ORG_TYPES_CREATABLE
  }
  return scenario.allowedTypeKeys
    .map((key) => ORG_TYPE_BY_KEY.get(key))
    .filter((t): t is OrgTypeDefinition => t != null)
}

export function recommendedTypeCode(scenario: OrgCreationScenario): number | null {
  if (scenario.recommendedTypeKey == null) {
    return null
  }
  return ORG_TYPE_BY_KEY.get(scenario.recommendedTypeKey)?.code ?? null
}
