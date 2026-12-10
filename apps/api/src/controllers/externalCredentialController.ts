import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type {
  ExternalCredentialHostTypeKey,
  ExternalCredentialResponse,
  ExternalCredentialRotationResponse,
  FeatureKey,
  RevealExternalCredentialResponse,
} from '@quiver/types'
import {
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE,
  EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY,
  createExternalCredentialRequestSchema,
  generateSlug,
  patchExternalCredentialRequestSchema,
  rotateExternalCredentialSecretRequestSchema,
} from '@quiver/types'
import { EXTERNAL_CREDENTIAL_AUDIT_ACTIONS } from '../audit/externalCredentialAuditActions'
import { Equipment } from '../entities/Equipment'
import { ExternalCredential } from '../entities/ExternalCredential'
import { ExternalCredentialRotation } from '../entities/ExternalCredentialRotation'
import { Location } from '../entities/Location'
import { OpsLicense } from '../entities/OpsLicense'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { Vendor } from '../entities/Vendor'
import { VendorContract } from '../entities/VendorContract'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { FeatureAccessResolver } from '../services/featureAccess/FeatureAccessResolver'
import {
  isRegularNetworkPrincipal,
  resolveAssignedPractices,
  type AssignedPracticeScope,
} from '../services/featureAccess/resolveAssignedPractices'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import { resolveReadableOpsScopeOrgIds } from '../services/operational/readableOpsScope'
import {
  assertCrossOrgWriteAccess,
  assertEffectiveOrgWriteAccess,
} from '../services/operational/opsScopeWriteTarget'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../services/authz/nonclinicalHostScope'
import {
  assertVendorOwnerWriteGate,
  createCredentialRowAccessEvaluator,
  maskCredentialPreview,
  resolveVisibleOrgScope,
  type CredentialRowAccess,
} from '../services/externalCredentials/externalCredentialAccess'
import {
  assertRevealAuditAvailable,
  authorizeVendorOrHostReveal,
  recordRevealAllowedFailClosed,
} from '../services/externalCredentials/externalCredentialRevealAudit'
import {
  getExternalCredentialPassword,
  putExternalCredentialPassword,
} from '../services/externalCredentials/ExternalCredentialSecretStore'
import { previewPassword } from '../services/crypto/passwordPreview'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import { parseBody } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'

export type ResolvedHost = {
  hostType: ExternalCredentialHostTypeKey
  hostId: number
  hostSlug: string
  hostLabel: string
  orgId: number
}

function hostFeatureKey(hostType: ExternalCredentialHostTypeKey): FeatureKey {
  return hostType === 'equipment' ? 'operational.equipment.manage' : 'operational.facilities.manage'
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
  const resolver = new FeatureAccessResolver(dataSource, p)
  const evalResult = await resolver.evaluateFeatureGrant(featureKey)
  if (!evalResult.granted) {
    const decisionReason = evalResult.reason
    const audit = req.audit
    if (audit) {
      await audit.log(
        {
          action: 'AUTHZ_FORBIDDEN',
          resourceType: 'authorization',
          resourceId: p.userId,
          details: {
            reason: `feature_gate:host:${hostType}:${featureKey}`,
            decisionReason,
          },
        },
        p,
      )
    }
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'You do not have access to external credentials for this record type.',
      { reason: decisionReason },
    )
    return false
  }
  if (hostType !== 'vendor' && opts?.hostOrgId != null && isRegularNetworkPrincipal(p)) {
    const assigned = await resolveAssignedPractices(dataSource, p, featureKey)
    if (assigned.kind === 'practices' && opts.hostOrgId === p.orgId) {
      const audit = req.audit
      if (audit) {
        await audit.log(
          {
            action: 'AUTHZ_FORBIDDEN',
            resourceType: 'authorization',
            resourceId: p.userId,
            details: {
              reason: `feature_gate:host:${hostType}:${featureKey}:network_org_subset`,
              decisionReason: 'practice-not-assigned',
            },
          },
          p,
        )
      }
      sendProblem(
        res,
        403,
        PROBLEM_TYPES.forbidden,
        'Access denied',
        'Network-level external credentials require an all-practices assignment.',
        { reason: 'practice-not-assigned' },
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

async function resolveHost(
  dataSource: DataSource,
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
  principal: Principal,
): Promise<ResolvedHost | null> {
  if (hostType === 'vendor') {
    const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, principal.effectiveOrgId)
    const v = await dataSource.getRepository(Vendor).findOne({
      where: { slug: hostSlug, orgId: In(scopeOrgIds) },
    })
    if (v == null || v.deactivatedAt != null) return null
    return {
      hostType,
      hostId: v.id,
      hostSlug: v.slug,
      hostLabel: v.name,
      orgId: v.orgId,
    }
  }

  const hostFeatureKeys =
    hostType === 'equipment'
      ? (['operational.equipment.manage'] as const)
      : (['operational.facilities.manage'] as const)
  const scopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, principal, {
    featureKeys: hostFeatureKeys,
  })
  if (scopeOrgIds.length === 0) return null
  switch (hostType) {
    case 'org': {
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: hostSlug, id: In(scopeOrgIds) },
      })
      if (org == null || org.deactivatedAt != null) return null
      return {
        hostType,
        hostId: org.id,
        hostSlug: org.slug,
        hostLabel: org.name,
        orgId: org.id,
      }
    }
    case 'location': {
      const loc = await dataSource.getRepository(Location).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (loc == null || loc.deactivatedAt != null) return null
      return {
        hostType,
        hostId: loc.id,
        hostSlug: loc.slug,
        hostLabel: loc.name,
        orgId: loc.orgId,
      }
    }
    case 'equipment': {
      const e = await dataSource.getRepository(Equipment).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (e == null || e.deactivatedAt != null) return null
      const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
      return {
        hostType,
        hostId: e.id,
        hostSlug: e.slug,
        hostLabel: parts.length > 0 ? parts.join(' ') : e.slug,
        orgId: e.orgId,
      }
    }
    case 'vendor_contract': {
      const vc = await dataSource.getRepository(VendorContract).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (vc == null || vc.deactivatedAt != null) return null
      const hostLabel =
        vc.description != null && vc.description.trim().length > 0
          ? vc.description.trim().slice(0, 120)
          : vc.slug
      return {
        hostType,
        hostId: vc.id,
        hostSlug: vc.slug,
        hostLabel,
        orgId: vc.orgId,
      }
    }
    case 'ops_license': {
      const lic = await dataSource.getRepository(OpsLicense).findOne({
        where: { slug: hostSlug, orgId: In(scopeOrgIds) },
      })
      if (lic == null || lic.deactivatedAt != null) return null
      const hostLabel =
        lic.issuingAuthority != null && lic.issuingAuthority.trim().length > 0
          ? `${lic.issuingAuthority} — ${lic.licenseNumber}`
          : lic.licenseNumber
      return {
        hostType,
        hostId: lic.id,
        hostSlug: lic.slug,
        hostLabel,
        orgId: lic.orgId,
      }
    }
    default:
      return null
  }
}

async function resolveHostById(
  dataSource: DataSource,
  hostType: ExternalCredentialHostTypeKey,
  hostId: number,
  orgId: number,
): Promise<ResolvedHost | null> {
  switch (hostType) {
    case 'org': {
      const org = await dataSource.getRepository(Org).findOne({ where: { id: hostId } })
      if (org == null || org.id !== orgId) return null
      return {
        hostType,
        hostId: org.id,
        hostSlug: org.slug,
        hostLabel: org.name,
        orgId: org.id,
      }
    }
    case 'location': {
      const loc = await dataSource.getRepository(Location).findOne({ where: { id: hostId, orgId } })
      if (loc == null) return null
      return {
        hostType,
        hostId: loc.id,
        hostSlug: loc.slug,
        hostLabel: loc.name,
        orgId: loc.orgId,
      }
    }
    case 'equipment': {
      const e = await dataSource.getRepository(Equipment).findOne({ where: { id: hostId, orgId } })
      if (e == null) return null
      const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
      return {
        hostType,
        hostId: e.id,
        hostSlug: e.slug,
        hostLabel: parts.length > 0 ? parts.join(' ') : e.slug,
        orgId: e.orgId,
      }
    }
    case 'vendor_contract': {
      const vc = await dataSource
        .getRepository(VendorContract)
        .findOne({ where: { id: hostId, orgId } })
      if (vc == null) return null
      return {
        hostType,
        hostId: vc.id,
        hostSlug: vc.slug,
        hostLabel:
          vc.description != null && vc.description.trim().length > 0
            ? vc.description.trim().slice(0, 120)
            : vc.slug,
        orgId: vc.orgId,
      }
    }
    case 'ops_license': {
      const lic = await dataSource
        .getRepository(OpsLicense)
        .findOne({ where: { id: hostId, orgId } })
      if (lic == null) return null
      return {
        hostType,
        hostId: lic.id,
        hostSlug: lic.slug,
        hostLabel:
          lic.issuingAuthority != null && lic.issuingAuthority.trim().length > 0
            ? `${lic.issuingAuthority} — ${lic.licenseNumber}`
            : lic.licenseNumber,
        orgId: lic.orgId,
      }
    }
    case 'vendor': {
      const v = await dataSource.getRepository(Vendor).findOne({ where: { id: hostId, orgId } })
      if (v == null) return null
      return {
        hostType,
        hostId: v.id,
        hostSlug: v.slug,
        hostLabel: v.name,
        orgId: v.orgId,
      }
    }
    default:
      return null
  }
}

function hostTypeKey(code: number): ExternalCredentialHostTypeKey {
  const def = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_CODE.get(code)
  if (def == null) throw new Error(`Unknown external credential host type code ${code}`)
  return def.key as ExternalCredentialHostTypeKey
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
  if (assigned.kind === 'unrestricted') return row
  // When unassigned, return row so assertHostFeature emits 403.
  if (assigned.kind === 'none') return row
  // Network-org host under selected-practices returns row so assertHostFeature emits 403.
  if (row.orgId === principal.orgId) return row
  // Practice-owned host must be in this host type's own feature assignment; otherwise 404.
  return assigned.practiceOrgIds.includes(row.orgId) ? row : null
}

/**
 * Every host type takes the switched-org write check first. A vendor host and
 * a credential in the effective org then skip the further cross-org edge.
 * The home-org and operator shortcuts live inside that first check.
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

function toResponse(
  row: ExternalCredential,
  host: ResolvedHost,
  access: CredentialRowAccess,
): ExternalCredentialResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    hostType: host.hostType,
    hostSlug: host.hostSlug,
    hostLabel: host.hostLabel,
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

/**
 * Encryption and decryption failures are upstream (KMS) failures, not bad
 * requests. A corrupt or unreadable ciphertext must never render as a blank
 * password (ADR-0005 rule 3), so every path that touches the store maps failure
 * onto the same 502.
 */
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

async function listByHost(
  dataSource: DataSource,
  req: Request,
  res: Response,
  p: Principal,
  hostTypeRaw: string,
  hostSlug: string,
  includeDeactivated: boolean,
): Promise<void> {
  const hostTypeDef = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostTypeRaw)
  if (hostTypeDef == null) {
    sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'Invalid hostType.')
    return
  }
  const hostType = hostTypeDef.key as ExternalCredentialHostTypeKey
  if (
    !(await assertHostFeature(dataSource, p, hostType, req, res, {
      hostOrgId: hostType === 'org' && hostSlug === p.orgSlug ? p.orgId : undefined,
    }))
  ) {
    return
  }

  const host = await resolveHost(dataSource, hostType, hostSlug, p)
  if (host == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
    return
  }
  if (!(await assertHostFeature(dataSource, p, hostType, req, res, { hostOrgId: host.orgId }))) {
    return
  }
  if (hostType === 'org') {
    if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
      return
    }
  } else if (
    !(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, hostType, host.hostId))
  ) {
    sendOutOfUnitScopeNotFound(res, 'Host not found')
    return
  }

  const rows = await dataSource.getRepository(ExternalCredential).find({
    where: {
      orgId: host.orgId,
      hostType: hostTypeDef.code,
      hostId: host.hostId,
      ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
    },
    order: { label: 'ASC', id: 'ASC' },
  })
  const evaluator = createCredentialRowAccessEvaluator(dataSource, p)
  const out = await Promise.all(
    rows.map(async (r) =>
      toResponse(r, host, await evaluator.evaluateRow(hostType, r.orgId, r.deactivatedAt != null)),
    ),
  )
  res.json(out)
}

async function listOrgWide(
  dataSource: DataSource,
  res: Response,
  p: Principal,
  hostTypeRaw: string | null,
  includeDeactivated: boolean,
): Promise<void> {
  let hostTypeFilterCode: number | null = null
  if (hostTypeRaw != null) {
    const hostTypeDef = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostTypeRaw)
    if (hostTypeDef == null) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'Invalid hostType.')
      return
    }
    hostTypeFilterCode = hostTypeDef.code
  }

  const { opsOrgIds, visibleOrgIds } = await resolveVisibleOrgScope(dataSource, p)
  const rows = await dataSource.getRepository(ExternalCredential).find({
    where: {
      orgId: In(visibleOrgIds),
      ...(hostTypeFilterCode != null ? { hostType: hostTypeFilterCode } : {}),
      ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
    },
    order: { label: 'ASC', id: 'ASC' },
  })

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

  const out: ExternalCredentialResponse[] = []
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
    const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
    if (host == null) continue
    const access = await evaluator.evaluateRow(ht, row.orgId, row.deactivatedAt != null)
    out.push(toResponse(row, host, access))
  }
  res.json(out)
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
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const hostTypeRaw = typeof req.query.hostType === 'string' ? req.query.hostType : null
      const hostSlug = typeof req.query.hostSlug === 'string' ? req.query.hostSlug : null
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated) === true

      // Host-scoped list requires both params. hostSlug without hostType is invalid.
      // hostType alone is an optional filter on the org-wide registry.
      if (hostSlug != null && hostTypeRaw == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'hostType is required when hostSlug is provided.',
        )
        return
      }

      if (hostTypeRaw != null && hostSlug != null) {
        await listByHost(dataSource, req, res, p, hostTypeRaw, hostSlug, includeDeactivated)
        return
      }
      await listOrgWide(dataSource, res, p, hostTypeRaw, includeDeactivated)
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = parseBody(req.body, createExternalCredentialRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const hostType = v.hostType as ExternalCredentialHostTypeKey
      if (
        !(await assertHostFeature(dataSource, p, hostType, req, res, {
          hostOrgId: hostType === 'org' && v.hostSlug === p.orgSlug ? p.orgId : undefined,
        }))
      ) {
        return
      }

      const host = await resolveHost(dataSource, hostType, v.hostSlug, p)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }
      if (
        !(await assertHostFeature(dataSource, p, hostType, req, res, { hostOrgId: host.orgId }))
      ) {
        return
      }
      if (hostType === 'org') {
        if (
          !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
        ) {
          return
        }
      } else if (
        !(await hostVisibleInNonclinicalScope(
          dataSource,
          p.nonclinicalScope,
          hostType,
          host.hostId,
        ))
      ) {
        sendOutOfUnitScopeNotFound(res, 'Host not found')
        return
      }
      if (!assertVendorOwnerWriteGate(p, hostType, host.orgId, 'create', res)) return
      if (!(await assertOperationalHostWrite(dataSource, p, hostType, host.orgId, res))) return

      const credentialSlug = generateSlug()
      const preview = previewPassword(v.password)
      const username = v.username ?? null
      let passwordCiphertext: string
      try {
        passwordCiphertext = await putExternalCredentialPassword(
          encryptedFields,
          credentialSlug,
          v.password,
        )
      } catch {
        sendSecretWriteFailed(res)
        return
      }

      const now = new Date()
      const hostTypeCode = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostType)!.code
      const row = dataSource.getRepository(ExternalCredential).create({
        slug: credentialSlug,
        orgId: host.orgId,
        hostType: hostTypeCode,
        hostId: host.hostId,
        label: v.label,
        portalUrl: v.portalUrl ?? null,
        username,
        passwordCiphertext,
        passwordPreview: preview,
        passwordRotatedAt: now,
        notes: v.notes ?? null,
      })

      let saved: ExternalCredential
      try {
        saved = await dataSource.getRepository(ExternalCredential).save(row)
      } catch (err) {
        // Nothing to roll back: the ciphertext only ever existed on the row that
        // failed to insert. There is no second store to clean up.
        if (isMysqlDuplicateKeyError(err)) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'External credential conflict')
          return
        }
        throw err
      }

      await appendRotation(dataSource, saved.id, p.userId, preview, v.rotationNote ?? null, now)

      if (req.audit) {
        await req.audit.log(
          {
            action: EXTERNAL_CREDENTIAL_AUDIT_ACTIONS.CREATED,
            resourceType: 'external_credential',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              hostType,
              hostSlug: host.hostSlug,
              label: saved.label,
              preview,
            },
          },
          p,
        )
      }
      const access = await createCredentialRowAccessEvaluator(dataSource, p).evaluateRow(
        hostType,
        saved.orgId,
        saved.deactivatedAt != null,
      )
      res.status(201).json(toResponse(saved, host, access))
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, patchExternalCredentialRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value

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
      if (!assertVendorOwnerWriteGate(p, ht, row.orgId, 'update', res)) return
      if (!(await assertOperationalHostWrite(dataSource, p, ht, row.orgId, res))) return

      const changed: string[] = []
      if (v.label !== undefined) {
        row.label = v.label
        changed.push('label')
      }
      if (v.portalUrl !== undefined) {
        row.portalUrl = v.portalUrl
        changed.push('portalUrl')
      }
      if (v.username !== undefined) {
        // The username is a plain column, and the ciphertext holds only the
        // password, so a rename no longer has to decrypt and re-encrypt anything.
        row.username = v.username
        changed.push('username')
      }
      if (v.notes !== undefined) {
        row.notes = v.notes
        changed.push('notes')
      }

      const saved = await dataSource.getRepository(ExternalCredential).save(row)
      const host = await resolveHostById(dataSource, ht, saved.hostId, saved.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }

      if (changed.length > 0 && req.audit) {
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
              changed,
            },
          },
          p,
        )
      }
      const access = await createCredentialRowAccessEvaluator(dataSource, p).evaluateRow(
        ht,
        saved.orgId,
        saved.deactivatedAt != null,
      )
      res.json(toResponse(saved, host, access))
    },

    rotateSecret: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return
      const parsed = parseBody(req.body, rotateExternalCredentialSecretRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value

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
      if (!assertVendorOwnerWriteGate(p, ht, row.orgId, 'rotate', res)) return
      if (!(await assertOperationalHostWrite(dataSource, p, ht, row.orgId, res))) return

      const preview = previewPassword(v.password)
      let rotatedCiphertext: string
      try {
        rotatedCiphertext = await putExternalCredentialPassword(
          encryptedFields,
          row.slug,
          v.password,
        )
      } catch {
        sendSecretWriteFailed(res)
        return
      }

      const now = new Date()
      row.passwordCiphertext = rotatedCiphertext
      row.passwordPreview = preview
      row.passwordRotatedAt = now
      if (v.username !== undefined) {
        row.username = v.username
      }
      const saved = await dataSource.getRepository(ExternalCredential).save(row)
      await appendRotation(dataSource, saved.id, p.userId, preview, v.note ?? null, now)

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
      const access = await createCredentialRowAccessEvaluator(dataSource, p).evaluateRow(
        ht,
        saved.orgId,
        saved.deactivatedAt != null,
      )
      res.json(toResponse(saved, host, access))
    },

    listRotations: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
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
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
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
      const body: RevealExternalCredentialResponse = {
        username: row.username,
        password,
      }
      res.json(body)
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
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
      if (!assertVendorOwnerWriteGate(p, ht, row.orgId, 'deactivate', res)) return
      if (!(await assertOperationalHostWrite(dataSource, p, ht, row.orgId, res))) return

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
