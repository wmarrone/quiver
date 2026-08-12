import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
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
import { getEnvName } from '../config/env'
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
import { isOperator } from '../services/authz/operatorAccess'
import { FeatureAccessResolver } from '../services/featureAccess/FeatureAccessResolver'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import { resolveOpsScopeOrgIds } from '../services/operational/resolveOpsScope'
import {
  assertNonclinicalAccess,
  assertUnrestrictedNonclinical,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import { hostVisibleInNonclinicalScope } from '../services/authz/nonclinicalHostScope'
import {
  deleteExternalCredentialSecret,
  getExternalCredentialSecret,
  putExternalCredentialSecret,
} from '../services/externalCredentials/ExternalCredentialSecretWriter'
import { previewPassword } from '../services/externalCredentials/passwordPreview'
import type { SecretsLoader } from '../services/secrets/SecretsLoader'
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
): Promise<boolean> {
  if (isOperator(p)) {
    return true
  }
  const featureKey = hostFeatureKey(hostType)
  const resolver = new FeatureAccessResolver(dataSource, p)
  if (await resolver.isFeatureEnabled(featureKey)) {
    return true
  }
  const audit = req.audit
  if (audit) {
    await audit.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason: `feature_gate:host:${hostType}:${featureKey}` },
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
  )
  return false
}

async function resolveHost(
  dataSource: DataSource,
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
  effectiveOrgId: number,
): Promise<ResolvedHost | null> {
  if (hostType === 'vendor') {
    const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, effectiveOrgId)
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

  const scopeOrgIds = await resolveOpsScopeOrgIds(dataSource, effectiveOrgId)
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

async function visibleOrgIds(dataSource: DataSource, effectiveOrgId: number): Promise<number[]> {
  const [ops, master] = await Promise.all([
    resolveOpsScopeOrgIds(dataSource, effectiveOrgId),
    resolveMasterDataScopeOrgIds(dataSource, effectiveOrgId),
  ])
  return [...new Set([...ops, ...master])]
}

async function findCredentialInScope(
  dataSource: DataSource,
  slug: string,
  effectiveOrgId: number,
): Promise<ExternalCredential | null> {
  const orgIds = await visibleOrgIds(dataSource, effectiveOrgId)
  return dataSource.getRepository(ExternalCredential).findOne({
    where: { slug, orgId: In(orgIds) },
  })
}

function canWriteCredential(p: Principal, orgId: number): boolean {
  return isOperator(p) || p.effectiveOrgId === orgId
}

function toResponse(row: ExternalCredential, host: ResolvedHost): ExternalCredentialResponse {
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
    passwordPreview: row.passwordPreview,
    passwordRotatedAt: row.passwordRotatedAt != null ? row.passwordRotatedAt.toISOString() : null,
    notes: row.notes,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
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
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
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
  const { dataSource, secrets, secretsManagerClient } = deps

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
        const hostTypeDef = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostTypeRaw)
        if (hostTypeDef == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'Invalid hostType.')
          return
        }
        const hostType = hostTypeDef.key as ExternalCredentialHostTypeKey
        if (!(await assertHostFeature(dataSource, p, hostType, req, res))) return

        const host = await resolveHost(dataSource, hostType, hostSlug, p.effectiveOrgId)
        if (host == null) {
          sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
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

        const rows = await dataSource.getRepository(ExternalCredential).find({
          where: {
            orgId: host.orgId,
            hostType: hostTypeDef.code,
            hostId: host.hostId,
            ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
          },
          order: { label: 'ASC', id: 'ASC' },
        })
        res.json(rows.map((r) => toResponse(r, host)))
        return
      }

      // Org-wide registry (ops ∪ master-data scope). Router already requires
      // facilities.manage or equipment.manage (or operator).
      let hostTypeFilterCode: number | null = null
      if (hostTypeRaw != null) {
        const hostTypeDef = EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(hostTypeRaw)
        if (hostTypeDef == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'Invalid hostType.')
          return
        }
        hostTypeFilterCode = hostTypeDef.code
      }

      const orgIds = await visibleOrgIds(dataSource, p.effectiveOrgId)
      const rows = await dataSource.getRepository(ExternalCredential).find({
        where: {
          orgId: In(orgIds),
          ...(hostTypeFilterCode != null ? { hostType: hostTypeFilterCode } : {}),
          ...(includeDeactivated ? {} : { deactivatedAt: IsNull() }),
        },
        order: { label: 'ASC', id: 'ASC' },
      })

      const out: ExternalCredentialResponse[] = []
      for (const row of rows) {
        const ht = hostTypeKey(row.hostType)
        if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
          continue
        }
        const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
        if (host == null) continue
        out.push(toResponse(row, host))
      }
      res.json(out)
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
      if (!(await assertHostFeature(dataSource, p, hostType, req, res))) return

      const host = await resolveHost(dataSource, hostType, v.hostSlug, p.effectiveOrgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }
      if (hostType === 'org') {
        if (
          !(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))
        ) {
          return
        }
      } else if (
        !(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, hostType, host.hostId))
      ) {
        sendOutOfUnitScopeNotFound(res, 'Host not found')
        return
      }
      // Vendor master-data: only owning org writes. Other hosts follow document ops-scope rules.
      if (hostType === 'vendor' && !canWriteCredential(p, host.orgId)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Access denied',
          'Only the owning organization can create credentials on a shared vendor.',
        )
        return
      }

      const org = await dataSource.getRepository(Org).findOne({ where: { id: host.orgId } })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const credentialSlug = generateSlug()
      const preview = previewPassword(v.password)
      const username = v.username ?? null
      const { secretArn } = await putExternalCredentialSecret(
        secretsManagerClient,
        secrets,
        getEnvName(),
        org.slug,
        credentialSlug,
        { username, password: v.password },
      )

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
        passwordSecretArn: secretArn,
        passwordPreview: preview,
        passwordRotatedAt: now,
        notes: v.notes ?? null,
      })

      let saved: ExternalCredential
      try {
        saved = await dataSource.getRepository(ExternalCredential).save(row)
      } catch (err) {
        try {
          await deleteExternalCredentialSecret(secretsManagerClient, secrets, secretArn)
        } catch {
          // best-effort cleanup
        }
        if (isMysqlDuplicateKeyError(err)) {
          sendProblem(res, 409, PROBLEM_TYPES.conflict, 'External credential conflict')
          return
        }
        throw err
      }

      await appendRotation(
        dataSource,
        saved.id,
        p.userId,
        preview,
        v.rotationNote ?? null,
        now,
      )

      if (req.audit) {
        await req.audit.log(
          {
            action: 'EXTERNAL_CREDENTIAL_CREATED',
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
      res.status(201).json(toResponse(saved, host))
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

      const row = await findCredentialInScope(dataSource, slug, p.effectiveOrgId)
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }
      if (ht === 'vendor' && !canWriteCredential(p, row.orgId)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Access denied',
          'Only the owning organization can update credentials on a shared vendor.',
        )
        return
      }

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
        row.username = v.username
        changed.push('username')
        // Keep SM username in sync when metadata username changes (password unchanged).
        if (row.passwordSecretArn == null || row.passwordSecretArn.length === 0) {
          sendProblem(
            res,
            502,
            PROBLEM_TYPES.upstreamError,
            'Secret unavailable',
            'Could not sync username to the credential secret. Try rotating it.',
          )
          return
        }
        try {
          const current = await getExternalCredentialSecret(secrets, row.passwordSecretArn, {
            forceRefresh: true,
          })
          const org = await dataSource.getRepository(Org).findOne({ where: { id: row.orgId } })
          if (org == null) {
            sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
            return
          }
          await putExternalCredentialSecret(
            secretsManagerClient,
            secrets,
            getEnvName(),
            org.slug,
            row.slug,
            { username: v.username, password: current.password },
            { allowOverwrite: true },
          )
        } catch {
          sendProblem(
            res,
            502,
            PROBLEM_TYPES.upstreamError,
            'Secret unavailable',
            'Could not sync username to the credential secret. Try rotating it.',
          )
          return
        }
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
            action: 'EXTERNAL_CREDENTIAL_UPDATED',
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
      res.json(toResponse(saved, host))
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

      const row = await findCredentialInScope(dataSource, slug, p.effectiveOrgId)
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }
      if (ht === 'vendor' && !canWriteCredential(p, row.orgId)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Access denied',
          'Only the owning organization can rotate credentials on a shared vendor.',
        )
        return
      }

      const org = await dataSource.getRepository(Org).findOne({ where: { id: row.orgId } })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const username = v.username !== undefined ? v.username : row.username
      const preview = previewPassword(v.password)
      const { secretArn } = await putExternalCredentialSecret(
        secretsManagerClient,
        secrets,
        getEnvName(),
        org.slug,
        row.slug,
        { username, password: v.password },
        { allowOverwrite: true },
      )

      const now = new Date()
      row.passwordSecretArn = secretArn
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
            action: 'EXTERNAL_CREDENTIAL_ROTATED',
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
      res.json(toResponse(saved, host))
    },

    listRotations: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = requireSlugParam(req, res, 'External credential', 'format-or-missing')
      if (slug == null) return

      const row = await findCredentialInScope(dataSource, slug, p.effectiveOrgId)
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }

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
        passwordPreview: r.passwordPreview,
        note: r.note,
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

      const row = await findCredentialInScope(dataSource, slug, p.effectiveOrgId)
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }

      const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
      if (host == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Host not found')
        return
      }

      if (row.passwordSecretArn == null || row.passwordSecretArn.length === 0) {
        sendProblem(
          res,
          502,
          PROBLEM_TYPES.upstreamError,
          'Secret unavailable',
          'Could not load the credential secret. Try rotating it.',
        )
        return
      }

      let payload: { username: string | null; password: string }
      try {
        payload = await getExternalCredentialSecret(secrets, row.passwordSecretArn, {
          forceRefresh: true,
        })
      } catch {
        sendProblem(
          res,
          502,
          PROBLEM_TYPES.upstreamError,
          'Secret unavailable',
          'Could not load the credential secret. Try rotating it.',
        )
        return
      }

      if (req.audit) {
        await req.audit.log(
          {
            action: 'EXTERNAL_CREDENTIAL_REVEALED',
            resourceType: 'external_credential',
            resourceId: row.id,
            details: {
              slug: row.slug,
              hostType: ht,
              hostSlug: host.hostSlug,
              label: row.label,
            },
          },
          p,
        )
      }

      res.setHeader('Cache-Control', 'no-store')
      const body: RevealExternalCredentialResponse = {
        // DB username is the display source of truth; SM carries the password.
        username: row.username,
        password: payload.password,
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

      const row = await findCredentialInScope(dataSource, slug, p.effectiveOrgId)
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'External credential not found')
        return
      }
      const ht = hostTypeKey(row.hostType)
      if (!(await assertHostFeature(dataSource, p, ht, req, res))) return
      if (!(await hostVisibleInNonclinicalScope(dataSource, p.nonclinicalScope, ht, row.hostId))) {
        sendOutOfUnitScopeNotFound(res, 'External credential not found')
        return
      }
      if (ht === 'vendor' && !canWriteCredential(p, row.orgId)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Access denied',
          'Only the owning organization can deactivate credentials on a shared vendor.',
        )
        return
      }

      const host = await resolveHostById(dataSource, ht, row.hostId, row.orgId)
      if (row.passwordSecretArn != null && row.passwordSecretArn.length > 0) {
        try {
          await deleteExternalCredentialSecret(
            secretsManagerClient,
            secrets,
            row.passwordSecretArn,
          )
        } catch {
          // Continue soft-delete even if secret already gone.
        }
      }
      row.deactivatedAt = new Date()
      row.passwordSecretArn = null
      await dataSource.getRepository(ExternalCredential).save(row)

      if (req.audit) {
        await req.audit.log(
          {
            action: 'EXTERNAL_CREDENTIAL_DEACTIVATED',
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
