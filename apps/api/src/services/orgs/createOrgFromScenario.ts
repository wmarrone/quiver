import type {
  AccessFamilies,
  CreateOrgFromScenarioRequest,
  CreateOrgFromScenarioResponse,
  CreateOrgRequest,
  OrgResponse,
  OrgWizardRelatedRole,
} from '@quiver/types'
import {
  ALL_ACCESS_FAMILIES,
  INVESTOR_ACCESS_FAMILIES,
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  holdingCycleWouldExistWithEdges,
  isPracticeOrgTypeCode,
  rejectOrgEhrBinding,
  validatePairing,
} from '@quiver/types'
import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { replaceOrgFeatureGrants } from '../featureAccess/materializeOrgFeatureGrants'
import { lockOrgRows } from '../orgRelationships/lockOrgRows'
import { isMysqlDuplicateKeyError } from '../../util/mysqlErrors'
import {
  EHR_PRACTICE_CLAIM_DETAIL,
  EHR_PRACTICE_CLAIM_TITLE,
  findConflictingEhrPracticeClaim,
  isEhrPracticeClaimDuplicateKey,
} from './ehrPracticeClaim'

const NETWORK_CODE = ORG_TYPE_BY_KEY.get('network')!.code
const INVESTOR_CODE = ORG_TYPE_BY_KEY.get('investor')!.code
const SUPPORT_CODE = ORG_TYPE_BY_KEY.get('support_service')!.code
const AUD_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_CODE = ORG_TYPE_BY_KEY.get('ent_practice')!.code

const PORTFOLIO = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const STAKEHOLDER = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const SUPPORT_SERVICE = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

export class OrgFromScenarioError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly detail: string,
  ) {
    super(detail)
    this.name = 'OrgFromScenarioError'
  }
}

export type OrgFromScenarioAuditEvent = {
  action: 'ORG_CREATED' | 'RELATIONSHIP_CREATED'
  resourceType: 'org' | 'org_relationship'
  resourceId: number
  details: Record<string, unknown>
}

export function orgToResponse(o: Org): OrgResponse {
  return {
    id: o.id,
    slug: o.slug,
    name: o.name,
    type: o.type,
    isHipaaCe: o.isHipaaCe,
    ehrSystem: o.ehrSystem,
    ehrPracticeId: o.ehrPracticeId,
    isPracticeGroup: o.isPracticeGroup,
    deactivatedAt: o.deactivatedAt != null ? o.deactivatedAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  }
}

function isHipaaCePracticeType(typeCode: number): boolean {
  return typeCode === AUD_CODE || typeCode === ENT_CODE
}

function validateEhrBinding(
  ehrSystem: number | null,
  ehrPracticeId: string | null,
): { ok: true } | { ok: false; message: string } {
  const message = rejectOrgEhrBinding(ehrSystem, ehrPracticeId)
  if (message != null) return { ok: false, message }
  return { ok: true }
}

function assertScenarioOrgType(body: CreateOrgFromScenarioRequest): void {
  const type = body.org.type
  switch (body.scenarioId) {
    case 'owned_clinic':
      if (!isHipaaCePracticeType(type)) {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          'Single EHR instance must be an Audiology or ENT practice.',
        )
      }
      break
    case 'practice_group':
      if (type !== NETWORK_CODE) {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          'Multiple EHR instances must create a Network (practice group).',
        )
      }
      break
    case 'network_region':
      if (type !== NETWORK_CODE) {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          'Ownership network must be a Network.',
        )
      }
      break
    case 'partner_vendor':
      if (type !== SUPPORT_CODE) {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          'Partner / vendor support must be a Support Service.',
        )
      }
      break
    case 'investor':
      if (type !== INVESTOR_CODE) {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          'Investor scenario must be an Investor org.',
        )
      }
      break
    case 'advanced':
      break
  }
}

function allowedRolesForScenario(
  scenarioId: CreateOrgFromScenarioRequest['scenarioId'],
  primaryType: number,
  primaryIsPracticeGroup: boolean,
): ReadonlySet<OrgWizardRelatedRole> {
  if (scenarioId === 'owned_clinic') {
    return new Set()
  }
  if (scenarioId === 'practice_group') {
    return new Set(['member_practice'])
  }
  if (scenarioId === 'network_region') {
    return new Set(['owned_practice', 'owned_group'])
  }
  if (scenarioId === 'investor') {
    return new Set(['stakeholder_target'])
  }
  if (scenarioId === 'partner_vendor') {
    return new Set(['support_client'])
  }
  if (isHipaaCePracticeType(primaryType)) {
    return new Set()
  }
  if (primaryType === NETWORK_CODE) {
    return primaryIsPracticeGroup
      ? new Set(['member_practice'])
      : new Set(['owned_practice', 'owned_group'])
  }
  if (primaryType === INVESTOR_CODE) {
    return new Set(['stakeholder_target'])
  }
  if (primaryType === SUPPORT_CODE) {
    return new Set(['support_client'])
  }
  return new Set()
}

type PersistableRelatedRole = Exclude<OrgWizardRelatedRole, 'owning_network' | 'parent_network'>

function edgeForRole(
  role: PersistableRelatedRole,
  primary: Org,
  related: Org,
): { source: Org; target: Org; context: number } {
  switch (role) {
    case 'member_practice':
    case 'owned_practice':
      return { source: primary, target: related, context: PORTFOLIO }
    case 'owned_group':
      return { source: primary, target: related, context: HOLDING }
    case 'stakeholder_target':
      return { source: primary, target: related, context: STAKEHOLDER }
    case 'support_client':
      return { source: primary, target: related, context: SUPPORT_SERVICE }
  }
}

async function persistRelationshipEdge(
  em: EntityManager,
  edge: { source: Org; target: Org; context: number },
  isHipaaBa: boolean,
  audits: OrgFromScenarioAuditEvent[],
): Promise<void> {
  if (edge.source.id === edge.target.id) {
    throw new OrgFromScenarioError(
      400,
      'Invalid relationship',
      'Source and target organization must differ.',
    )
  }
  const locked = await lockOrgRows(em, [edge.source.id, edge.target.id])
  const lockedSrc = locked.find((o) => o.id === edge.source.id)
  const lockedTgt = locked.find((o) => o.id === edge.target.id)
  if (
    lockedSrc == null ||
    lockedTgt == null ||
    lockedSrc.deactivatedAt != null ||
    lockedTgt.deactivatedAt != null
  ) {
    throw new OrgFromScenarioError(
      400,
      'Invalid reference',
      'sourceOrgId and targetOrgId must refer to existing organizations.',
    )
  }
  const pairing = validatePairing(lockedSrc.type, edge.context, lockedTgt.type)
  if (!pairing.ok) {
    throw new OrgFromScenarioError(400, 'Invalid relationship', pairing.message)
  }
  if (pairing.forbidsHipaaBa === true && isHipaaBa) {
    throw new OrgFromScenarioError(
      400,
      'Invalid relationship',
      'Stakeholder relationships cannot be marked as HIPAA business associate edges.',
    )
  }
  if (edge.context === PORTFOLIO && isPracticeOrgTypeCode(edge.target.type)) {
    const existingParent = await em.getRepository(OrgRelationship).findOne({
      where: {
        targetOrgId: edge.target.id,
        context: PORTFOLIO,
        deactivatedAt: IsNull(),
      },
    })
    if (existingParent != null && existingParent.sourceOrgId !== edge.source.id) {
      throw new OrgFromScenarioError(
        409,
        'Conflict',
        'This practice already has a portfolio parent.',
      )
    }
  }
  if (edge.context === HOLDING) {
    const rows = await em.getRepository(OrgRelationship).find({
      where: { context: HOLDING, deactivatedAt: IsNull() },
      select: ['sourceOrgId', 'targetOrgId'],
    })
    if (holdingCycleWouldExistWithEdges(rows, edge.source.id, edge.target.id)) {
      throw new OrgFromScenarioError(
        400,
        'Invalid relationship',
        'This holding edge would create a cycle.',
      )
    }
  }
  const duplicate = await em.getRepository(OrgRelationship).findOne({
    where: {
      sourceOrgId: edge.source.id,
      targetOrgId: edge.target.id,
      context: edge.context,
      deactivatedAt: IsNull(),
    },
  })
  if (duplicate != null) {
    throw new OrgFromScenarioError(409, 'Conflict', 'This relationship already exists.')
  }
  const rel = em.getRepository(OrgRelationship).create({
    sourceOrgId: edge.source.id,
    targetOrgId: edge.target.id,
    context: edge.context,
    isHipaaBa,
    deactivatedAt: null,
    metadata: null,
  })
  const savedRel = await em.getRepository(OrgRelationship).save(rel)
  audits.push({
    action: 'RELATIONSHIP_CREATED',
    resourceType: 'org_relationship',
    resourceId: savedRel.id,
    details: {
      sourceOrgId: savedRel.sourceOrgId,
      targetOrgId: savedRel.targetOrgId,
      context: savedRel.context,
      isHipaaBa: savedRel.isHipaaBa,
    },
  })
}

function assertParentCanOwn(parent: Org, body: CreateOrgFromScenarioRequest): void {
  if (parent.type !== NETWORK_CODE) {
    throw new OrgFromScenarioError(400, 'Invalid request', 'Parent must be a Network.')
  }
  if (parent.deactivatedAt != null) {
    throw new OrgFromScenarioError(
      400,
      'Invalid reference',
      `Parent organization ${parent.slug} was not found.`,
    )
  }
  const creatingPractice =
    body.scenarioId === 'owned_clinic' || isHipaaCePracticeType(body.org.type)
  const creatingPracticeGroup =
    body.scenarioId === 'practice_group' ||
    (body.org.type === NETWORK_CODE && body.org.isPracticeGroup === true)
  if (
    body.scenarioId === 'investor' ||
    body.scenarioId === 'partner_vendor' ||
    body.scenarioId === 'advanced'
  ) {
    throw new OrgFromScenarioError(
      400,
      'Invalid request',
      'This scenario cannot be created under a parent.',
    )
  }
  if (body.scenarioId === 'network_region') {
    throw new OrgFromScenarioError(
      400,
      'Invalid request',
      'A nested ownership network cannot be created from a parent in this flow.',
    )
  }
  if (parent.isPracticeGroup) {
    if (!creatingPractice || creatingPracticeGroup) {
      throw new OrgFromScenarioError(
        400,
        'Invalid request',
        'A practice group can only own member practices.',
      )
    }
    return
  }
  if (!creatingPractice && !creatingPracticeGroup) {
    throw new OrgFromScenarioError(
      400,
      'Invalid request',
      'This parent can only own a practice or a practice group.',
    )
  }
}

function parentEdgeForChild(
  parent: Org,
  primary: Org,
): { source: Org; target: Org; context: number } {
  if (isHipaaCePracticeType(primary.type)) {
    return { source: parent, target: primary, context: PORTFOLIO }
  }
  return { source: parent, target: primary, context: HOLDING }
}

function assertRelatedType(role: OrgWizardRelatedRole, related: Org): void {
  const typeKey = ORG_TYPE_BY_CODE.get(related.type)?.key
  if (role === 'owning_network' || role === 'parent_network') {
    if (related.type !== NETWORK_CODE) {
      throw new OrgFromScenarioError(400, 'Invalid request', `${role} must be a Network.`)
    }
  }
  if (role === 'member_practice' || role === 'owned_practice') {
    if (!isPracticeOrgTypeCode(related.type)) {
      throw new OrgFromScenarioError(
        400,
        'Invalid request',
        `${role} must be an Audiology or ENT practice.`,
      )
    }
  }
  if (role === 'owned_group') {
    if (related.type !== NETWORK_CODE || !related.isPracticeGroup) {
      throw new OrgFromScenarioError(
        400,
        'Invalid request',
        'owned_group must be a practice-group Network.',
      )
    }
  }
  if (role === 'stakeholder_target' || role === 'support_client') {
    if (related.type !== NETWORK_CODE && !isPracticeOrgTypeCode(related.type)) {
      throw new OrgFromScenarioError(
        400,
        'Invalid request',
        `${role} must be a Network or practice (${typeKey ?? related.type}).`,
      )
    }
  }
}

async function persistOrg(
  em: EntityManager,
  input: CreateOrgRequest,
  forced?: { isPracticeGroup?: boolean },
): Promise<Org> {
  const ehrSystem = input.ehrSystem ?? null
  const ehrPracticeIdRaw =
    input.ehrPracticeId != null && input.ehrPracticeId.trim() !== ''
      ? input.ehrPracticeId.trim()
      : null
  const ehrPracticeId = ehrSystem == null ? null : ehrPracticeIdRaw
  const ehrCheck = validateEhrBinding(ehrSystem, ehrPracticeId)
  if (!ehrCheck.ok) {
    throw new OrgFromScenarioError(400, 'Invalid request', ehrCheck.message)
  }
  const isPracticeGroup =
    input.type === NETWORK_CODE
      ? (forced?.isPracticeGroup ?? input.isPracticeGroup ?? false)
      : false
  const isCe = isHipaaCePracticeType(input.type) || isPracticeGroup || (input.isHipaaCe ?? false)
  const repo = em.getRepository(Org)
  const claimTaken = await findConflictingEhrPracticeClaim(repo, ehrSystem, ehrPracticeId)
  if (claimTaken != null) {
    throw new OrgFromScenarioError(409, EHR_PRACTICE_CLAIM_TITLE, EHR_PRACTICE_CLAIM_DETAIL)
  }
  if (input.slug != null) {
    const taken = await repo.findOne({ where: { slug: input.slug } })
    if (taken != null) {
      throw new OrgFromScenarioError(
        409,
        'Duplicate slug',
        'An organization with this slug already exists.',
      )
    }
  }
  const o = repo.create({
    name: input.name,
    type: input.type,
    isHipaaCe: isCe,
    isPracticeGroup,
    deactivatedAt: null,
    ehrSystem,
    ehrPracticeId,
    ...(input.slug != null ? { slug: input.slug } : {}),
  })
  try {
    return await repo.save(o)
  } catch (e) {
    if (isEhrPracticeClaimDuplicateKey(e)) {
      throw new OrgFromScenarioError(409, EHR_PRACTICE_CLAIM_TITLE, EHR_PRACTICE_CLAIM_DETAIL)
    }
    if (isMysqlDuplicateKeyError(e)) {
      throw new OrgFromScenarioError(
        409,
        'Duplicate slug',
        'An organization with this slug already exists.',
      )
    }
    throw e
  }
}

async function applyFamilies(
  em: EntityManager,
  orgId: number,
  orgType: number,
  isPracticeGroup: boolean,
  families: AccessFamilies | null,
): Promise<number> {
  return replaceOrgFeatureGrants(em, orgId, orgType, isPracticeGroup, families)
}

function assertSupportClinicalRequiresBa(
  orgType: number,
  families: AccessFamilies | null,
  isHipaaBa: boolean | undefined,
  related: CreateOrgFromScenarioRequest['related'],
): void {
  if (orgType !== SUPPORT_CODE || families?.clinical !== true) {
    return
  }
  if (isHipaaBa !== true) {
    throw new OrgFromScenarioError(
      400,
      'Invalid request',
      'HIPAA BA is required when a Support Service org is granted clinical access.',
    )
  }
  const hasClient = (related ?? []).some((item) => item.role === 'support_client')
  if (!hasClient) {
    throw new OrgFromScenarioError(
      400,
      'Invalid request',
      'A Support Service org with clinical access needs at least one client organization.',
    )
  }
}

function resolveFamilies(
  body: CreateOrgFromScenarioRequest,
  orgType: number,
): AccessFamilies | null {
  if (orgType === INVESTOR_CODE || body.scenarioId === 'investor') {
    return { ...INVESTOR_ACCESS_FAMILIES }
  }
  if (body.scenarioId === 'practice_group') {
    return body.accessFamilies ?? { ...ALL_ACCESS_FAMILIES }
  }
  return body.accessFamilies ?? null
}

export async function createOrgFromScenario(
  dataSource: DataSource,
  body: CreateOrgFromScenarioRequest,
): Promise<{ result: CreateOrgFromScenarioResponse; audits: OrgFromScenarioAuditEvent[] }> {
  assertScenarioOrgType(body)

  const primaryForcedPg =
    body.scenarioId === 'practice_group'
      ? true
      : body.scenarioId === 'network_region'
        ? false
        : undefined

  const audits: OrgFromScenarioAuditEvent[] = []

  const { primary, relatedOrgs } = await dataSource.transaction(async (em) => {
    const primary = await persistOrg(em, body.org, { isPracticeGroup: primaryForcedPg })
    const families = resolveFamilies(body, primary.type)
    assertSupportClinicalRequiresBa(primary.type, families, body.isHipaaBa, body.related)
    const featureOverrideCount = await applyFamilies(
      em,
      primary.id,
      primary.type,
      primary.isPracticeGroup,
      families,
    )
    audits.push({
      action: 'ORG_CREATED',
      resourceType: 'org',
      resourceId: primary.id,
      details: {
        slug: primary.slug,
        name: primary.name,
        type: primary.type,
        isHipaaCe: primary.isHipaaCe,
        scenarioId: body.scenarioId,
        accessFamilies: families,
        featureOverrideCount,
      },
    })

    const allowedRoles = allowedRolesForScenario(
      body.scenarioId,
      primary.type,
      primary.isPracticeGroup,
    )
    const relatedOrgs: Org[] = []
    const related = body.related ?? []
    const namedSlugs = [
      ...related.flatMap((item) => ('orgSlug' in item ? [item.orgSlug] : [])),
      ...(body.parentOrgSlug != null ? [body.parentOrgSlug] : []),
    ]
    const existingOrgIds: number[] = []
    for (const slug of namedSlugs) {
      const found = await em.getRepository(Org).findOne({ where: { slug }, select: ['id'] })
      if (found != null) existingOrgIds.push(found.id)
    }
    await lockOrgRows(em, existingOrgIds)

    for (const item of related) {
      if (!allowedRoles.has(item.role)) {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          `Related role ${item.role} is not allowed for this scenario.`,
        )
      }
      let other: Org
      if ('orgSlug' in item) {
        const found = await em.getRepository(Org).findOne({ where: { slug: item.orgSlug } })
        if (found == null || found.deactivatedAt != null) {
          throw new OrgFromScenarioError(
            400,
            'Invalid reference',
            `Related organization ${item.orgSlug} was not found.`,
          )
        }
        other = found
      } else {
        const createForcedPg = item.role === 'owned_group' ? true : undefined
        other = await persistOrg(em, item.create, { isPracticeGroup: createForcedPg })
        const nestedFamilies =
          other.type === INVESTOR_CODE
            ? INVESTOR_ACCESS_FAMILIES
            : (item.create.accessFamilies ?? null)
        const nestedOverrideCount = await applyFamilies(
          em,
          other.id,
          other.type,
          other.isPracticeGroup,
          nestedFamilies,
        )
        relatedOrgs.push(other)
        audits.push({
          action: 'ORG_CREATED',
          resourceType: 'org',
          resourceId: other.id,
          details: {
            slug: other.slug,
            name: other.name,
            type: other.type,
            isHipaaCe: other.isHipaaCe,
            nestedFor: item.role,
            accessFamilies: nestedFamilies,
            featureOverrideCount: nestedOverrideCount,
          },
        })
      }
      assertRelatedType(item.role, other)
      if (item.role === 'owning_network' || item.role === 'parent_network') {
        throw new OrgFromScenarioError(
          400,
          'Invalid request',
          'A parent is attached with parentOrgSlug, not related owning_network or parent_network.',
        )
      }
      const edge = edgeForRole(item.role, primary, other)
      const isHipaaBa = edge.context === SUPPORT_SERVICE ? (body.isHipaaBa ?? false) : false
      await persistRelationshipEdge(em, edge, isHipaaBa, audits)
    }

    if (body.parentOrgSlug != null) {
      const parent = await em.getRepository(Org).findOne({ where: { slug: body.parentOrgSlug } })
      if (parent == null || parent.deactivatedAt != null) {
        throw new OrgFromScenarioError(
          400,
          'Invalid reference',
          `Parent organization ${body.parentOrgSlug} was not found.`,
        )
      }
      assertParentCanOwn(parent, body)
      await persistRelationshipEdge(em, parentEdgeForChild(parent, primary), false, audits)
    }

    return { primary, relatedOrgs }
  })

  return {
    result: {
      org: orgToResponse(primary),
      relatedOrgs: relatedOrgs.map(orgToResponse),
    },
    audits,
  }
}

export type OrgFromScenarioPreview = {
  scenarioId: CreateOrgFromScenarioRequest['scenarioId']
  primary: {
    name: string
    type: number
    isPracticeGroup: boolean
    isHipaaCe: boolean
    ehrSystem: number | null
    ehrPracticeId: string | null
    accessFamilies: AccessFamilies | null
  }
  nestedOrgs: Array<{
    role: OrgWizardRelatedRole
    name: string
    type: number
    isPracticeGroup: boolean
    isHipaaCe: boolean
  }>
  plannedEdges: Array<{
    role: string
    sourceLabel: string
    targetLabel: string
    context: number
    isHipaaBa: boolean
  }>
}

/**
 * Read-only preview of `createOrgFromScenario` (R9). Runs the exact same scenario validation
 * without mutating any rows.
 */
export async function previewOrgFromScenario(
  dataSource: DataSource,
  body: CreateOrgFromScenarioRequest,
): Promise<OrgFromScenarioPreview> {
  assertScenarioOrgType(body)
  const primaryForcedPg =
    body.scenarioId === 'practice_group'
      ? true
      : body.scenarioId === 'network_region'
        ? false
        : undefined
  const isPracticeGroup =
    body.org.type === NETWORK_CODE ? (primaryForcedPg ?? body.org.isPracticeGroup ?? false) : false
  const isHipaaCe =
    isHipaaCePracticeType(body.org.type) || isPracticeGroup || (body.org.isHipaaCe ?? false)
  const ehrSystem = body.org.ehrSystem ?? null
  const ehrPracticeId =
    ehrSystem == null
      ? null
      : body.org.ehrPracticeId != null && body.org.ehrPracticeId.trim() !== ''
        ? body.org.ehrPracticeId.trim()
        : null
  const ehrCheck = validateEhrBinding(ehrSystem, ehrPracticeId)
  if (!ehrCheck.ok) {
    throw new OrgFromScenarioError(400, 'Invalid request', ehrCheck.message)
  }
  const families = resolveFamilies(body, body.org.type)
  assertSupportClinicalRequiresBa(body.org.type, families, body.isHipaaBa, body.related)

  const allowedRoles = allowedRolesForScenario(body.scenarioId, body.org.type, isPracticeGroup)
  const nestedOrgs: OrgFromScenarioPreview['nestedOrgs'] = []
  const plannedEdges: OrgFromScenarioPreview['plannedEdges'] = []

  const repo = dataSource.getRepository(Org)
  for (const item of body.related ?? []) {
    if (!allowedRoles.has(item.role)) {
      throw new OrgFromScenarioError(
        400,
        'Invalid request',
        `Related role ${item.role} is not allowed for this scenario.`,
      )
    }
    if ('orgSlug' in item) {
      const found = await repo.findOne({ where: { slug: item.orgSlug } })
      if (found == null || found.deactivatedAt != null) {
        throw new OrgFromScenarioError(
          400,
          'Invalid reference',
          `Related organization ${item.orgSlug} was not found.`,
        )
      }
      assertRelatedType(item.role, found)
      const context =
        item.role === 'owned_group'
          ? HOLDING
          : item.role === 'stakeholder_target'
            ? STAKEHOLDER
            : item.role === 'support_client'
              ? SUPPORT_SERVICE
              : PORTFOLIO
      plannedEdges.push({
        role: item.role,
        sourceLabel: body.org.name,
        targetLabel: found.slug,
        context,
        isHipaaBa: context === SUPPORT_SERVICE ? (body.isHipaaBa ?? false) : false,
      })
    } else {
      const createForcedPg = item.role === 'owned_group' ? true : undefined
      const nestedPg =
        item.create.type === NETWORK_CODE
          ? (createForcedPg ?? item.create.isPracticeGroup ?? false)
          : false
      const nestedCe =
        isHipaaCePracticeType(item.create.type) || nestedPg || (item.create.isHipaaCe ?? false)
      nestedOrgs.push({
        role: item.role,
        name: item.create.name,
        type: item.create.type,
        isPracticeGroup: nestedPg,
        isHipaaCe: nestedCe,
      })
      const context =
        item.role === 'owned_group'
          ? HOLDING
          : item.role === 'stakeholder_target'
            ? STAKEHOLDER
            : item.role === 'support_client'
              ? SUPPORT_SERVICE
              : PORTFOLIO
      plannedEdges.push({
        role: item.role,
        sourceLabel: body.org.name,
        targetLabel: item.create.name,
        context,
        isHipaaBa: context === SUPPORT_SERVICE ? (body.isHipaaBa ?? false) : false,
      })
    }
  }

  if (body.parentOrgSlug != null) {
    const parent = await repo.findOne({ where: { slug: body.parentOrgSlug } })
    if (parent == null || parent.deactivatedAt != null) {
      throw new OrgFromScenarioError(
        400,
        'Invalid reference',
        `Parent organization ${body.parentOrgSlug} was not found.`,
      )
    }
    assertParentCanOwn(parent, body)
    plannedEdges.push({
      role: 'parent',
      sourceLabel: parent.slug,
      targetLabel: body.org.name,
      context: isHipaaCePracticeType(body.org.type) ? PORTFOLIO : HOLDING,
      isHipaaBa: false,
    })
  }

  return {
    scenarioId: body.scenarioId,
    primary: {
      name: body.org.name,
      type: body.org.type,
      isPracticeGroup,
      isHipaaCe,
      ehrSystem,
      ehrPracticeId,
      accessFamilies: families,
    },
    nestedOrgs,
    plannedEdges,
  }
}
