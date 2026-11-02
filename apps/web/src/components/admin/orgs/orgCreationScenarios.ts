import {
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
  ORG_TYPES_CREATABLE,
  defaultAccessFamiliesForScenario,
  type AccessFamilies,
  type OrgCreationScenarioId,
  type OrgResponse,
  type OrgTypeDefinition,
  type OrgTypeKey,
  type OrgWizardRelatedRole,
} from '@quiver/types'

export type OrgCreationSectionId =
  | 'practices'
  | 'ownership_network'
  | 'financial_visibility'
  | 'support_services'

export type OrgCreationSection = {
  id: OrgCreationSectionId
  title: string
  description: string
}

export const ORG_CREATION_SECTIONS: readonly OrgCreationSection[] = [
  {
    id: 'practices',
    title: 'Practices',
    description:
      'A practice is the EHR and PHI boundary. Choose one EHR instance or a practice group wrapping several.',
  },
  {
    id: 'ownership_network',
    title: 'Ownership network',
    description:
      'A parent whose users can view and manage owned practices (by role and the access families you choose next).',
  },
  {
    id: 'financial_visibility',
    title: 'Financial visibility only',
    description:
      'Read-only financial rollups. No clinical access and no management of practice data.',
  },
  {
    id: 'support_services',
    title: 'Support services',
    description:
      'A partner org that provides clinical and/or operational support to practices or practice groups — not ownership.',
  },
]

export type RelatedOrgSlot = {
  role: OrgWizardRelatedRole
  label: string
  hint: string
  multiplicity: 'one' | 'many'
  allowedTypeKeys: readonly OrgTypeKey[]
  /** When creating a Network in this slot, set isPracticeGroup. */
  createIsPracticeGroup?: boolean
}

export type OrgCreationScenario = {
  id: OrgCreationScenarioId
  section: OrgCreationSectionId | null
  title: string
  summary: string
  interaction: string
  allowedTypeKeys: readonly OrgTypeKey[]
  recommendedTypeKey: OrgTypeKey | null
  isPracticeGroup?: boolean
  followUps: readonly string[]
  useWhen: string
  dontUseWhen: string
  relatedSlots: readonly RelatedOrgSlot[]
}

const MEMBER_PRACTICE_SLOT: RelatedOrgSlot = {
  role: 'member_practice',
  label: 'Member practices',
  hint: 'Each EHR instance is its own practice. If you use operating units, each one belongs to a single member practice and cannot span two EHRs.',
  multiplicity: 'many',
  allowedTypeKeys: ['aud_practice', 'ent_practice'],
}

const OWNED_PRACTICE_SLOT: RelatedOrgSlot = {
  role: 'owned_practice',
  label: 'Owned practices',
  hint: 'Practices this network holds in portfolio.',
  multiplicity: 'many',
  allowedTypeKeys: ['aud_practice', 'ent_practice'],
}

const OWNED_GROUP_SLOT: RelatedOrgSlot = {
  role: 'owned_group',
  label: 'Owned practice groups',
  hint: 'Practice-group Networks held via Holding (not Portfolio).',
  multiplicity: 'many',
  allowedTypeKeys: ['network'],
  createIsPracticeGroup: true,
}

const STAKEHOLDER_TARGET_SLOT: RelatedOrgSlot = {
  role: 'stakeholder_target',
  label: 'Portfolio companies',
  hint: 'Networks or practices this investor can see (read-only, no clinical).',
  multiplicity: 'many',
  allowedTypeKeys: ['network', 'aud_practice', 'ent_practice'],
}

const SUPPORT_CLIENT_SLOT: RelatedOrgSlot = {
  role: 'support_client',
  label: 'Client organizations',
  hint: 'Networks, practice groups, or practices this partner supports.',
  multiplicity: 'many',
  allowedTypeKeys: ['network', 'aud_practice', 'ent_practice'],
}

export const ORG_CREATION_SCENARIOS: readonly OrgCreationScenario[] = [
  {
    id: 'owned_clinic',
    section: 'practices',
    title: 'Single EHR instance',
    summary: 'One Audiology or ENT practice mapped to a single EHR connection.',
    interaction:
      'Clinic staff belong here. Attach a parent later from an ownership network or practice group.',
    allowedTypeKeys: ['aud_practice', 'ent_practice'],
    recommendedTypeKey: 'aud_practice',
    followUps: [
      'Bind EHR system / practice id when ready.',
      'Invite clinic staff.',
      'Attach a parent later from that network or practice group’s Overview.',
      'Slices inside one practice can use operating units (exclusive, and can grant access) or location tags (overlapping filters). Neither is required. Do not create a child Network for region or brand.',
    ],
    useWhen: 'One practice that delivers care, holds PHI, and maps to a single EHR connection.',
    dontUseWhen:
      'One legal practice on multiple EHR instances — use Multiple EHR instances. Do not merge retail, ENT, and consulting into one org.',
    relatedSlots: [],
  },
  {
    id: 'practice_group',
    section: 'practices',
    title: 'Multiple EHR instances',
    summary: 'One legal practice on more than one EHR — a Network flagged as a practice group.',
    interaction:
      'Owners sit on this group Network. Each EHR stays its own practice (PHI boundary), attached with Portfolio.',
    allowedTypeKeys: ['network'],
    recommendedTypeKey: 'network',
    isPracticeGroup: true,
    followUps: [
      'Create each EHR instance as its own Aud/ENT practice org, or add members below.',
      'Put owners / managers on this Network (not only on one practice).',
      'Attach a parent later from that ownership network’s Overview.',
      'If you use operating units, each one belongs to a single member practice and cannot span two EHR practices. "Riverton on Suno and CounselEAR" is two units (or use location tags for a filter only). Group owners on the Network see every member’s units.',
    ],
    useWhen:
      'One real-world practice business runs on more than one EHR vendor or instance and should be administered as one.',
    dontUseWhen:
      'An ownership parent over many distinct clinics — use Ownership network. Do not add a child Network for in-practice region or brand.',
    relatedSlots: [MEMBER_PRACTICE_SLOT],
  },
  {
    id: 'network_region',
    section: 'ownership_network',
    title: 'Ownership network (parent)',
    summary:
      'Shared governance over separate practice orgs (each practice is still its own EHR / PHI boundary).',
    interaction:
      'Users of this org can view and manage owned-practice clinical, financial, and operational data according to the families you choose next and their Admin flag.',
    allowedTypeKeys: ['network'],
    recommendedTypeKey: 'network',
    isPracticeGroup: false,
    followUps: [
      'Use Holding only when the child is another Network of practices that needs its own home org.',
      'Use Portfolio for Network → practice ownership.',
      'Region, brand, or prior-ownership slices inside one practice can use operating units or location tags. Operating units are optional.',
    ],
    useWhen:
      'Grouping separate practice orgs for ownership or governance, or giving someone a home org that only reaches those practices.',
    dontUseWhen:
      'You only need region, brand, or prior-ownership slices inside one practice. Create the practice (or practice group). Operating units (exclusive, and can grant access) and location tags (overlapping filters) are both optional. Do not add Holding children for that.',
    relatedSlots: [OWNED_PRACTICE_SLOT, OWNED_GROUP_SLOT],
  },
  {
    id: 'investor',
    section: 'financial_visibility',
    title: 'Investor / PE fund',
    summary:
      'Read-only financial visibility via Stakeholder edges. No clinical access, no practice management.',
    interaction:
      'Investor users stay in this org. Stakeholder paths are read-only and never grant PHI.',
    allowedTypeKeys: ['investor'],
    recommendedTypeKey: 'investor',
    followUps: [
      'Invite investor users only into this Investor org — not practice memberships.',
      'Expect no clinical / PHI tools and no IWMS writes on Stakeholder-only paths.',
    ],
    useWhen: 'A fund needs financial rollup visibility without operating clinics.',
    dontUseWhen:
      'Expecting write admin, operational management, or clinical access through Stakeholder.',
    relatedSlots: [STAKEHOLDER_TARGET_SLOT],
  },
  {
    id: 'partner_vendor',
    section: 'support_services',
    title: 'Partner / vendor support',
    summary: 'HR, RCM, facilities, or IT support under contract — not ownership.',
    interaction:
      'Vendor users live in this org. A Support Service edge reaches client Networks or practices. Clinical access requires a HIPAA BAA.',
    allowedTypeKeys: ['support_service'],
    recommendedTypeKey: 'support_service',
    followUps: [
      'Put vendor users in this org — not practice memberships.',
      'HIPAA BA is required when this org is granted clinical access.',
    ],
    useWhen: 'An external company operates under contract across the portfolio or a carve-out.',
    dontUseWhen: 'Giving partners home memberships inside clinics “for convenience.”',
    relatedSlots: [SUPPORT_CLIENT_SLOT],
  },
] as const

/** Footer escape hatch — not shown as a scenario card. */
export const ADVANCED_ORG_CREATION_SCENARIO: OrgCreationScenario = {
  id: 'advanced',
  section: null,
  title: 'Advanced: pick type manually',
  summary: 'Skip the scenario and choose any creatable org type.',
  interaction: 'You already know the exact type. Access families and optional edges still apply.',
  allowedTypeKeys: ORG_TYPES_CREATABLE.map((t) => t.key),
  recommendedTypeKey: null,
  followUps: [],
  useWhen: 'You already know the exact org type and follow-up edges.',
  dontUseWhen: 'You are unsure — pick a scenario above instead.',
  relatedSlots: [],
}

export function scenarioById(id: OrgCreationScenarioId): OrgCreationScenario {
  if (id === 'advanced') {
    return ADVANCED_ORG_CREATION_SCENARIO
  }
  const found = ORG_CREATION_SCENARIOS.find((s) => s.id === id)
  if (found == null) {
    throw new Error(`Unknown org creation scenario: ${id}`)
  }
  return found
}

export function relatedSlotsForScenario(
  scenario: OrgCreationScenario,
  selectedTypeKey: OrgTypeKey | null,
): readonly RelatedOrgSlot[] {
  if (scenario.id !== 'advanced') {
    return scenario.relatedSlots
  }
  if (selectedTypeKey === 'aud_practice' || selectedTypeKey === 'ent_practice') {
    return []
  }
  if (selectedTypeKey === 'network') {
    return [OWNED_PRACTICE_SLOT, OWNED_GROUP_SLOT]
  }
  if (selectedTypeKey === 'investor') {
    return [STAKEHOLDER_TARGET_SLOT]
  }
  if (selectedTypeKey === 'support_service') {
    return [SUPPORT_CLIENT_SLOT]
  }
  return []
}

export function familiesForScenario(
  scenarioId: OrgCreationScenarioId,
  orgType?: number,
  isPracticeGroup?: boolean,
): AccessFamilies | null {
  return defaultAccessFamiliesForScenario(scenarioId, orgType, isPracticeGroup)
}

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

export function scenariosInSection(
  sectionId: OrgCreationSectionId,
): readonly OrgCreationScenario[] {
  return ORG_CREATION_SCENARIOS.filter((s) => s.section === sectionId)
}

/** Scenarios a parent org can launch when creating a child from its detail. */
export function scenariosForParent(parent: OrgResponse): readonly OrgCreationScenario[] {
  if (parent.deactivatedAt != null) {
    return []
  }
  if (ORG_TYPE_BY_CODE.get(parent.type)?.key !== 'network') {
    return []
  }
  if (parent.isPracticeGroup) {
    return ORG_CREATION_SCENARIOS.filter((s) => s.id === 'owned_clinic')
  }
  return ORG_CREATION_SCENARIOS.filter((s) => s.id === 'owned_clinic' || s.id === 'practice_group')
}

export function followUpsForLaunch(
  scenario: OrgCreationScenario,
  source: 'list' | 'parent',
): readonly string[] {
  if (source === 'list') {
    return scenario.followUps
  }
  return scenario.followUps.filter((step) => !/attach a parent later/i.test(step))
}
