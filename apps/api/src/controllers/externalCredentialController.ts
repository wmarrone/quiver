import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type {
  CredentialTypeKey,
  ExternalCredentialHostTypeKey,
  ExternalCredentialLinkedContract,
  ExternalCredentialResponse,
  ExternalCredentialRotationResponse,
  FeatureKey,
  RevealExternalCredentialResponse,
} from '@quiver/types'
import {
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
  createExternalCredentialRequestSchema,
  generateSlug,
  listExternalCredentialsQuerySchema,
  patchExternalCredentialRequestSchema,
  rotateExternalCredentialSecretRequestSchema,
} from '@quiver/types'
import type { z } from 'zod'
import { EXTERNAL_CREDENTIAL_AUDIT_ACTIONS } from '../audit/externalCredentialAuditActions'
import { ExternalCredential } from '../entities/ExternalCredential'
import { ExternalCredentialRotation } from '../entities/ExternalCredentialRotation'
import { User } from '../entities/User'
import {
  PROBLEM_TYPES,
  sendProblem,
  sendProblemResult,
  type ProblemResult,
} from '../middleware/problemJson'
import { hostVisibleInNonclinicalScope } from '../services/authz/nonclinicalHostScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import { previewPassword } from '../services/crypto/passwordPreview'
import {
  assertVendorOwnerWriteGate,
  createCredentialRowAccessEvaluator,
  maskCredentialPreview,
  resolveVisibleOrgScope,
  type CredentialRowAccess,
} from '../services/externalCredentials/externalCredentialAccess'
import {
  hostFeatureKey,
  hostTypeKey,
  resolveHost,
  resolveHostById,
  type ResolvedHost,
} from '../services/externalCredentials/externalCredentialHostResolver'
import {
  credentialTypeAuditValue,
  hydrateLinkedContractStates,
  loadContractSlugById,
  mapCredentialTypeFields,
  resolveCredentialTypeCode,
  validateContractLinkTarget,
} from '../services/externalCredentials/externalCredentialLinkService'
import {
  assertRevealAuditAvailable,
  authorizeVendorOrHostReveal,
  recordRevealAllowedFailClosed,
} from '../services/externalCredentials/externalCredentialRevealAudit'
import {
  getExternalCredentialPassword,
  putExternalCredentialPassword,
} from '../services/externalCredentials/ExternalCredentialSecretStore'
import { FeatureAccessResolver } from '../services/featureAccess/FeatureAccessResolver'
import {
  isRegularNetworkPrincipal,
  resolveAssignedPractices,
  type AssignedPracticeScope,
} from '../services/featureAccess/resolveAssignedPractices'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../services/operational/opsScopeWriteTarget'
import type { Principal } from '../types/principal'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBody, parseQuery } from '../util/zodBody'

type CreateBody = z.output<typeof createExternalCredentialRequestSchema>
type PatchBody = z.output<typeof patchExternalCredentialRequestSchema>

async function sendHostFeatureForbidden(
  req: Request,
  res: Response,
  p: Principal,
  reason: string,
  decisionReason: string,
  detail: string,
): Promise<void> {
  if (req.audit) {
    await req.audit.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason, decisionReason },
      },
      p,
    )
  }
  sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Access denied', detail, {
    reason: decisionReason,
  })
}

async function assertHostFeature(
  dataSource: DataSource,
  p: Principal,
  hostType: ExternalCredentialHostTypeKey,
  req: Request,
  res: Response,
  opts?: { hostOrgId?: number },
): Promise<boolean> {
  const featureKey = hostFeatureKey(hostType)
  const evalResult = await new FeatureAccessResolver(dataSource, p).evaluateFeatureGrant(featureKey)
  if (!evalResult.granted) {
    await sendHostFeatureForbidden(
      req,
      res,
      p,
      `feature_gate:host:${hostType}:${featureKey}`,
      evalResult.reason,
      'You do not have access to external credentials for this record type.',
    )
    return false
  }
  if (hostType !== 'vendor' && opts?.hostOrgId != null && isRegularNetworkPrincipal(p)) {
    const assigned = await resolveAssignedPractices(dataSource, p, featureKey)
    if (assigned.kind === 'practices' && opts.hostOrgId === p.orgId) {
      await sendHostFeatureForbidden(
        req,
        res,
        p,
        `feature_gate:host:${hostType}:${featureKey}:network_org_subset`,
        'practice-not-assigned',
        'Network-level external credentials require an all-practices assignment.',
      )
      return false
    }
  }
  return true
}

function credentialOrgAllowedForAssignedScope(
  principal: Principal,
  rowOrgId: number,
  assigned: AssignedPracticeScope,
): boolean {
  if (assigned.kind === 'unrestricted') return true
  if (assigned.kind === 'none') return false
  if (rowOrgId === principal.orgId) return false
  return assigned.practiceOrgIds.includes(rowOrgId)
}

async function findCredentialInScope(
  dataSource: DataSource,
  slug: string,
  principal: Principal,
): Promise<ExternalCredential | null> {
  const { opsOrgIds, visibleOrgIds: orgIds } = await resolveVisibleOrgScope(dataSource, principal)
  if (orgIds.length === 0) return null
  const row = await dataSource.getRepository(ExternalCredential).findOne({
    where: { slug, orgId: In(orgIds) },
  })
  if (row == null) return null

  const ht = hostTypeKey(row.hostType)
  if (ht === 'vendor') return row
  if (!opsOrgIds.has(row.orgId)) return null

  const assigned = await resolveAssignedPractices(dataSource, principal, hostFeatureKey(ht))
  if (assigned.kind === 'unrestricted' || assigned.kind === 'none') return row
  if (row.orgId === principal.orgId) return row
  return assigned.practiceOrgIds.includes(row.orgId) ? row : null
}

/**
 * Every host type takes the switched-org write check first. A vendor host and
 * a credential in the effective org then skip the further cross-org edge.
 */
async function assertOperationalHostWrite(
  dataSource: DataSource,
  principal: Principal,
  hostType: ExternalCredentialHostTypeKey,
  orgId: number,
  res: Response,
): Promise<boolean> {
  if (!(await assertEffectiveOrgWriteAccess(dataSource, principal, res))) return false
  if (hostType === 'vendor' || principal.effectiveOrgId === orgId) return true
  return assertCrossOrgWriteAccess(dataSource, principal, orgId, res)
}

/**
 * Shared response mapper for all paths returning `ExternalCredentialResponse`
 * (QVR-203 access/masking + QVR-201 credential type & BH201P-4 linked-contract visibility).
 */
function toResponse(
  row: ExternalCredential,
  host: ResolvedHost,
  access: CredentialRowAccess,
  linkedContract: ExternalCredentialLinkedContract | null,
): ExternalCredentialResponse {
  const typeFields = mapCredentialTypeFields(row.credentialType)
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    hostType: host.hostType,
    hostSlug: host.hostSlug,
    hostLabel: host.hostLabel,
    credentialType: typeFields.credentialType,
    credentialTypeUnknown: typeFields.credentialTypeUnknown,
    linkedContract,
    label: row.label,
    portalUrl: row.portalUrl,
    username: row.username,
    passwordPreview: maskCredentialPreview(row.passwordPreview, access.maskPreview),
    passwordRotatedAt: row.passwordRotatedAt != null ? row.passwordRotatedAt.toISOString() : null,
    notes: row.notes,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    canReveal: access.canReveal,
    canWrite: access.canWrite,
  }
}

async function respondSingleCredential(
  dataSource: DataSource,
  res: Response,
  p: Principal,
  row: ExternalCredential,
  host: ResolvedHost,
  ht: ExternalCredentialHostTypeKey,
  status = 200,
): Promise<void> {
  const [access, linkedMap] = await Promise.all([
    createCredentialRowAccessEvaluator(dataSource, p).evaluateRow(
      ht,
      row.orgId,
      row.deactivatedAt != null,
    ),
    hydrateLinkedContractStates(dataSource, p, [row]),
  ])
  res.status(status).json(toResponse(row, host, access, linkedMap.get(row.id) ?? null))
}

async function appendRotation(
  dataSource: DataSource,
  credentialId: number,
  rotatedByUserId: number,
  passwordPreview: string,
  note: string | null,
  at: Date,
): Promise<void> {
  const repo = dataSource.getRepository(ExternalCredentialRotation)
  await repo.save(
    repo.create({
      externalCredentialId: credentialId,
      rotatedAt: at,
      rotatedByUserId,
      passwordPreview,
      note,
    }),
  )
}

export type ExternalCredentialControllerDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
}

function sendSecretUnavailable(res: Response): void {
  sendProblem(
    res,
    502,
    PROBLEM_TYPES.upstreamError,
    'Secret unavailable',
    'Could not load the credential secret. Try rotating it.',
  )
}

function sendSecretWriteFailed(res: Response): void {
  sendProblem(
    res,
    502,
    PROBLEM_TYPES.upstreamError,
    'Secret unavailable',
    'Could not encrypt the credential password. Try again.',
  )
}

async function authorizeAndResolveHost(
  dataSource: DataSource,
  req: Request,
  res: Response,
  p: Principal,
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
): Promise<ResolvedHost | null> {
  if (
    !(await assertHostFeature(dataSource, p, hostType, req, res, {
      hostOrgId: hostType === 'org' && hostSlug === p.orgSlug ? p.orgId : undefined,
    }))
  ) {
    return null
  }
  const host = await resolveHost(dataSource, hostType, hostSlug, p)
  if (host == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
    return null
  }
  if (!(await assertHostFeature(dataSource, p, hostType, req, res, { hostOrgId: host.orgId }))) {
    return null
  }
  if (hostType === 'org') {
    if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
      return null
    }
  } else if (
    !(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, hostType, host.hostId))
  ) {
    sendOutOfUnitScopeNotFound(res, 'Host not found')
    return null
  }
  return host
}

async function resolveActiveCredentialForWrite(
  dataSource: DataSource,
  req: Request,
  res: Response,
  p: Principal,
  slug: string,
  verb: 'update' | 'rotate' | 'deactivate',
): Promise<{ row: ExternalCredential; ht: ExternalCredentialHostTypeKey } | null> {
  const row = await findCredentialInScope(dataSource, slug, p)
  if (row == null || row.deactivatedAt != null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
    return null
  }
  const ht = hostTypeKey(row.hostType)
  if (!(await assertHostFeature(dataSource, p, ht, req, res, { hostOrgId: row.orgId }))) {
    return null
  }
  if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
    sendOutOfUnitScopeNotFound(res, 'External credential not found')
    return null
  }
  if (!assertVendorOwnerWriteGate(p, ht, row.orgId, verb, res)) return null
  if (!(await assertOperationalHostWrite(dataSource, p, ht, row.orgId, res))) return null
  return { row, ht }
}

/**
 * Shared per-row visibility filter, QVR-203 access evaluation, and BH201P-4 batched
 * linked-contract hydration used by both `listOrgWide` and `listByLinkedContract`
 * (Bob 1 / BH201P-2: one loop, one mapper).
 */
async function mapVisibleCandidateRows(
  dataSource: DataSource,
  p: Principal,
  opsOrgIds: ReadonlySet<number>,
  rows: readonly ExternalCredential[],
  credentialTypeCode: number | null,
): Promise<ExternalCredentialResponse[]> {
  const resolver = new FeatureAccessResolver(dataSource, p)
  const evaluator = createCredentialRowAccessEvaluator(dataSource, p, opsOrgIds)
  const assignedCache = new Map<FeatureKey, AssignedPracticeScope>()
  const getAssigned = async (key: FeatureKey): Promise<AssignedPracticeScope> => {
    const hit = assignedCache.get(key)
    if (hit != null) return hit
    const resolved = await resolveAssignedPractices(dataSource, p, key)
    assignedCache.set(key, resolved)
    return resolved
  }

  const visible: Array<{
    row: ExternalCredential
    host: ResolvedHost
    ht: ExternalCredentialHostTypeKey
  }> = []
  for (const row of rows) {
    const ht = hostTypeKey(row.hostType)
    const fk = hostFeatureKey(ht)
    if (!(await resolver.isFeatureEnabled(fk))) continue
    if (ht !== 'vendor') {
      if (!opsOrgIds.has(row.orgId)) continue
      const assigned = await getAssigned(fk)
      if (!credentialOrgAllowedForAssignedScope(p, row.orgId, assigned)) continue
    }
    if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
      continue
    }
    if (credentialTypeCode != null && row.credentialType !== credentialTypeCode) continue
    const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
    if (host == null) continue
    visible.push({ row, host, ht })
  }

  const linkedMap = await hydrateLinkedContractStates(
    dataSource,
    p,
    visible.map((v) => v.row),
  )
  return Promise.all(
    visible.map(async ({ row, host, ht }) =>
      toResponse(
        row,
        host,
        await evaluator.evaluateRow(ht, row.orgId, row.deactivatedAt != null),
        linkedMap.get(row.id) ?? null,
      ),
    ),
  )
}

async function listByHost(
  dataSource: DataSource,
  req: Request,
  res: Response,
  p: Principal,
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
  includeDeactivated: boolean,
): Promise<void> {
  const host = await authorizeAndResolveHost(dataSource, req, res, p, hostType, hostSlug)
  if (host == null) return

  const hostTypeCode = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostType)!.code
  const rows = await dataSource.getRepository(ExternalCredential).find({
    where: {
      orgId: host.orgId,
      hostType: hostTypeCode,
      hostId: host.hostId,
      ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
    },
    order: { label: 'ASC', id: 'ASC' },
  })
  const evaluator = createCredentialRowAccessEvaluator(dataSource, p)
  const linkedMap = await hydrateLinkedContractStates(dataSource, p, rows)
  const out = await Promise.all(
    rows.map(async (r) =>
      toResponse(
        r,
        host,
        await evaluator.evaluateRow(hostType, r.orgId, r.deactivatedAt != null),
        linkedMap.get(r.id) ?? null,
      ),
    ),
  )
  res.json(out)
}

async function listByLinkedContract(
  dataSource: DataSource,
  req: Request,
  res: Response,
  p: Principal,
  linkedContractSlug: string,
  credentialTypeCode: number | null,
  includeDeactivated: boolean,
): Promise<void> {
  const contractHost = await authorizeAndResolveHost(
    dataSource,
    req,
    res,
    p,
    'vendor_contract',
    linkedContractSlug,
  )
  if (contractHost == null) return

  const { opsOrgIds, visibleOrgIds } = await resolveVisibleOrgScope(dataSource, p)
  const rows = await dataSource.getRepository(ExternalCredential).find({
    where: {
      linkedVendorContractId: contractHost.hostId,
      orgId: In(visibleOrgIds),
      ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
    },
    order: { label: 'ASC', id: 'ASC' },
  })
  res.json(await mapVisibleCandidateRows(dataSource, p, opsOrgIds, rows, credentialTypeCode))
}

async function listOrgWide(
  dataSource: DataSource,
  res: Response,
  p: Principal,
  hostType: ExternalCredentialHostTypeKey | null,
  credentialTypeCode: number | null,
  includeDeactivated: boolean,
): Promise<void> {
  const hostTypeFilterCode =
    hostType != null ? EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostType)!.code : null
  const { opsOrgIds, visibleOrgIds } = await resolveVisibleOrgScope(dataSource, p)
  const rows = await dataSource.getRepository(ExternalCredential).find({
    where: {
      orgId: In(visibleOrgIds),
      ...(hostTypeFilterCode != null ? { hostType: hostTypeFilterCode } : {}),
      ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
    },
    order: { label: 'ASC', id: 'ASC' },
  })
  res.json(await mapVisibleCandidateRows(dataSource, p, opsOrgIds, rows, credentialTypeCode))
}

async function saveNewCredentialRow(
  dataSource: DataSource,
  res: Response,
  params: {
    host: ResolvedHost
    v: CreateBody
    linkedContractId: number | null
    slug: string
    passwordCiphertext: string
    preview: string
    now: Date
  },
): Promise<ExternalCredential | null> {
  const { host, v, linkedContractId, slug, passwordCiphertext, preview, now } = params
  const repo = dataSource.getRepository(ExternalCredential)
  const row = repo.create({
    slug,
    orgId: host.orgId,
    hostType: EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(host.hostType)!.code,
    hostId: host.hostId,
    credentialType: resolveCredentialTypeCode(v.credentialType),
    linkedVendorContractId: linkedContractId,
    label: v.label,
    portalUrl: v.portalUrl ?? null,
    username: v.username ?? null,
    passwordCiphertext,
    passwordPreview: preview,
    passwordRotatedAt: now,
    notes: v.notes ?? null,
  })
  try {
    return await repo.save(row)
  } catch (err) {
    if (isMysqlDuplicateKeyError(err)) {
      sendProblem(res, 409, PROBLEM_TYPES.conflict, 'External credential conflict')
      return null
    }
    throw err
  }
}

async function persistNewCredential(
  deps: ExternalCredentialControllerDeps,
  req: Request,
  res: Response,
  p: Principal,
  host: ResolvedHost,
  v: CreateBody,
  linked: { contractId: number; contractSlug: string } | null,
): Promise<void> {
  const { dataSource, encryptedFields } = deps
  const slug = generateSlug()
  const preview = previewPassword(v.password)
  let passwordCiphertext: string
  try {
    passwordCiphertext = await putExternalCredentialPassword(encryptedFields, slug, v.password)
  } catch {
    sendSecretWriteFailed(res)
    return
  }

  const now = new Date()
  const saved = await saveNewCredentialRow(dataSource, res, {
    host,
    v,
    linkedContractId: linked?.contractId ?? null,
    slug,
    passwordCiphertext,
    preview,
    now,
  })
  if (saved == null) return

  await appendRotation(dataSource, saved.id, p.userId, preview, v.rotationNote ?? null, now)
  if (req.audit) {
    await req.audit.log(
      {
        action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.CREATED,
        resourceType: 'external_credential',
        resourceId: saved.id,
        details: {
          slug: saved.slug,
          hostType: host.hostType,
          hostSlug: host.hostSlug,
          label: saved.label,
          credentialType: v.credentialType,
          ...(linked != null ? { linkedContractSlug: linked.contractSlug } : {}),
        },
      },
      p,
    )
  }
  await respondSingleCredential(dataSource, res, p, saved, host, host.hostType, 201)
}

type LinkedContractPatchResult =
  | { kind: 'ok'; change?: { from: string | null; to: string | null } }
  | ProblemResult

async function applyLinkedContractPatch(
  dataSource: DataSource,
  p: Principal,
  row: ExternalCredential,
  ht: ExternalCredentialHostTypeKey,
  host: ResolvedHost,
  linkedContractSlug: string | null | undefined,
): Promise<LinkedContractPatchResult> {
  if (linkedContractSlug === undefined) return { kind: 'ok' }
  const previousSlug = await loadContractSlugById(dataSource, row.linkedVendorContractId)
  if (linkedContractSlug === null) {
    if (row.linkedVendorContractId == null) return { kind: 'ok' }
    row.linkedVendorContractId = null
    return { kind: 'ok', change: { from: previousSlug, to: null } }
  }
  const validated = await validateContractLinkTarget(dataSource, p, {
    credentialOrgId: row.orgId,
    hostType: ht,
    hostLocationSlug: ht === 'location' ? host.hostSlug : null,
    linkedContractSlug,
  })
  if (validated.kind === 'problem') return validated
  if (validated.contractId === row.linkedVendorContractId) return { kind: 'ok' }
  row.linkedVendorContractId = validated.contractId
  return { kind: 'ok', change: { from: previousSlug, to: validated.contractSlug } }
}

type PatchApplyResult =
  | {
      kind: 'ok'
      changed: string[]
      credentialTypeChange?: { from: string | null; to: CredentialTypeKey }
      linkedContractChange?: { from: string | null; to: string | null }
    }
  | ProblemResult

async function applyPatchUpdates(
  dataSource: DataSource,
  p: Principal,
  row: ExternalCredential,
  ht: ExternalCredentialHostTypeKey,
  host: ResolvedHost,
  v: PatchBody,
): Promise<PatchApplyResult> {
  const linkResult = await applyLinkedContractPatch(
    dataSource,
    p,
    row,
    ht,
    host,
    v.linkedContractSlug,
  )
  if (linkResult.kind === 'problem') return linkResult

  const changed: string[] = []
  if (linkResult.change != null) changed.push('linkedContract')

  let credentialTypeChange: { from: string | null; to: CredentialTypeKey } | undefined
  if (v.credentialType !== undefined) {
    const nextCode = resolveCredentialTypeCode(v.credentialType)
    if (nextCode !== row.credentialType) {
      credentialTypeChange = {
        from: credentialTypeAuditValue(row.credentialType),
        to: v.credentialType,
      }
      row.credentialType = nextCode
      changed.push('credentialType')
    }
  }
  if (v.label !== undefined) {
    row.label = v.label
    changed.push('label')
  }
  if (v.portalUrl !== undefined) {
    row.portalUrl = v.portalUrl
    changed.push('portalUrl')
  }
  if (v.username !== undefined) {
    row.username = v.username
    changed.push('username')
  }
  if (v.notes !== undefined) {
    row.notes = v.notes
    changed.push('notes')
  }

  return {
    kind: 'ok',
    changed,
    credentialTypeChange,
    linkedContractChange: linkResult.change,
  }
}

export function createExternalCredentialController(deps: ExternalCredentialControllerDeps): {
  list: RequestHandler
  create: RequestHandler
  update: RequestHandler
  rotateSecret: RequestHandler
  listRotations: RequestHandler
  reveal: RequestHandler
  remove: RequestHandler
} {
  const { dataSource, encryptedFields } = deps

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const parsed = parseQuery(req.query, listExternalCredentialsQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const q = parsed.value
      const credentialTypeCode =
        q.credentialType != null
          ? resolveCredentialTypeCode(q.credentialType as CredentialTypeKey)
          : null

      if (q.linkedContractSlug != null) {
        await listByLinkedContract(
          dataSource,
          req,
          res,
          p,
          q.linkedContractSlug,
          credentialTypeCode,
          q.includeDeactivated,
        )
        return
      }
      if (q.hostType != null && q.hostSlug != null) {
        await listByHost(
          dataSource,
          req,
          res,
          p,
          q.hostType as ExternalCredentialHostTypeKey,
          q.hostSlug,
          q.includeDeactivated,
        )
        return
      }
      await listOrgWide(
        dataSource,
        res,
        p,
        (q.hostType as ExternalCredentialHostTypeKey | undefined) ?? null,
        credentialTypeCode,
        q.includeDeactivated,
      )
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const parsed = parseBody(req.body, createExternalCredentialRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const hostType = v.hostType as ExternalCredentialHostTypeKey
      const host = await authorizeAndResolveHost(dataSource, req, res, p, hostType, v.hostSlug)
      if (host == null) return
      if (!assertVendorOwnerWriteGate(p, hostType, host.orgId, 'create', res)) return
      if (!(await assertOperationalHostWrite(dataSource, p, hostType, host.orgId, res))) return

      let linked: { contractId: number; contractSlug: string } | null = null
      if (v.linkedContractSlug != null) {
        const validated = await validateContractLinkTarget(dataSource, p, {
          credentialOrgId: host.orgId,
          hostType,
          hostLocationSlug: hostType === 'location' ? host.hostSlug : null,
          linkedContractSlug: v.linkedContractSlug,
        })
        if (validated.kind === 'problem') {
          sendProblemResult(res, validated)
          return
        }
        linked = { contractId: validated.contractId, contractSlug: validated.contractSlug }
      }
      await persistNewCredential(deps, req, res, p, host, v, linked)
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, patchExternalCredentialRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const target = await resolveActiveCredentialForWrite(dataSource, req, res, p, slug, 'update')
      if (target == null) return
      const { row, ht } = target
      const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }
      const applied = await applyPatchUpdates(dataSource, p, row, ht, host, parsed.value)
      if (applied.kind === 'problem') {
        sendProblemResult(res, applied)
        return
      }
      const saved = await dataSource.getRepository(ExternalCredential).save(row)
      if (applied.changed.length > 0 && req.audit) {
        await req.audit.log(
          {
            action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.UPDATED,
            resourceType: 'external_credential',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              hostType: ht,
              hostSlug: host.hostSlug,
              label: saved.label,
              changed: applied.changed,
              ...(applied.credentialTypeChange != null
                ? { credentialTypeChange: applied.credentialTypeChange }
                : {}),
              ...(applied.linkedContractChange != null
                ? { linkedContractChange: applied.linkedContractChange }
                : {}),
            },
          },
          p,
        )
      }
      await respondSingleCredential(dataSource, res, p, saved, host, ht)
    },

    rotateSecret: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, rotateExternalCredentialSecretRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const target = await resolveActiveCredentialForWrite(dataSource, req, res, p, slug, 'rotate')
      if (target == null) return
      const { row, ht } = target

      const preview = previewPassword(parsed.value.password)
      let rotatedCiphertext: string
      try {
        rotatedCiphertext = await putExternalCredentialPassword(
          encryptedFields,
          row.slug,
          parsed.value.password,
        )
      } catch {
        sendSecretWriteFailed(res)
        return
      }
      const now = new Date()
      row.passwordCiphertext = rotatedCiphertext
      row.passwordPreview = preview
      row.passwordRotatedAt = now
      if (parsed.value.username !== undefined) row.username = parsed.value.username
      const saved = await dataSource.getRepository(ExternalCredential).save(row)
      await appendRotation(dataSource, saved.id, p.userId, preview, parsed.value.note ?? null, now)

      const host = await resolveHostById(dataSource, ht, saved.hostId, saved.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }
      if (req.audit) {
        await req.audit.log(
          {
            action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.ROTATED,
            resourceType: 'external_credential',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              hostType: ht,
              hostSlug: host.hostSlug,
              label: saved.label,
              preview,
            },
          },
          p,
        )
      }
      await respondSingleCredential(dataSource, res, p, saved, host, ht)
    },

    listRotations: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return

      const row = await findCredentialInScope(dataSource, slug, p)
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res, { hostOrgId: row.orgId }))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }

      const access = await createCredentialRowAccessEvaluator(dataSource, p).evaluateRow(
        ht,
        row.orgId,
        row.deactivatedAt != null,
      )
      const rotations = await dataSource.getRepository(ExternalCredentialRotation).find({
        where: { externalCredentialId: row.id },
        order: { rotatedAt: 'DESC', id: 'DESC' },
      })
      const userIds = rotations
        .map((r) => r.rotatedByUserId)
        .filter((id): id is number => id != null)
      const users =
        userIds.length === 0
          ? []
          : await dataSource.getRepository(User).find({
              where: { id: In([...new Set(userIds)]) },
              select: ['id', 'slug'],
            })
      const slugById = new Map(users.map((u) => [u.id, u.slug]))

      const out: ExternalCredentialRotationResponse[] = rotations.map((r) => ({
        id: r.id,
        rotatedAt: r.rotatedAt.toISOString(),
        rotatedByUserSlug:
          r.rotatedByUserId != null ? (slugById.get(r.rotatedByUserId) ?? null) : null,
        passwordPreview: maskCredentialPreview(r.passwordPreview, access.maskPreview),
        note: r.note,
        canReveal: access.canReveal,
      }))
      res.json(out)
    },

    reveal: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return

      const row = await findCredentialInScope(dataSource, slug, p)
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res, { hostOrgId: row.orgId }))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }
      if (!(await assertOperationalHostWrite(dataSource, p, ht, row.orgId, res))) return

      const direction = await authorizeVendorOrHostReveal(dataSource, req, res, p, row, ht)
      if (direction == null) return

      const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }
      if (!assertRevealAuditAvailable(req, res)) return

      let password: string
      try {
        password = await getExternalCredentialPassword(encryptedFields, row.slug, row)
      } catch {
        sendSecretUnavailable(res)
        return
      }
      if (!(await recordRevealAllowedFailClosed(req, res, p, row, ht, host.hostSlug, direction))) {
        return
      }

      res.setHeader('Cache-Control', 'no-store')
      const body: RevealExternalCredentialResponse = { username: row.username, password }
      res.json(body)
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) return
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return

      const target = await resolveActiveCredentialForWrite(
        dataSource,
        req,
        res,
        p,
        slug,
        'deactivate',
      )
      if (target == null) return
      const { row, ht } = target

      const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
      row.deactivatedAt = new Date()
      row.passwordCiphertext = null
      await dataSource.getRepository(ExternalCredential).save(row)

      if (req.audit) {
        await req.audit.log(
          {
            action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.DEACTIVATED,
            resourceType: 'external_credential',
            resourceId: row.id,
            details: {
              slug: row.slug,
              hostType: ht,
              hostSlug: host?.hostSlug ?? null,
              label: row.label,
            },
          },
          p,
        )
      }
      res.status(204).end()
    },
  }
}
