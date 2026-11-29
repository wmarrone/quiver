import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { AuthDomain } from '../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../entities/AuthDomainOrgMembership'
import { FeatureDefault } from '../entities/FeatureDefault'
import { Org } from '../entities/Org'
import { OrgRelationship } from '../entities/OrgRelationship'
import { User } from '../entities/User'
import { UserFeatureAssignment } from '../entities/UserFeatureAssignment'
import type { Principal } from '../types/principal'
import { findWriteCatalogMatch, matchRouteTemplate } from './mcpWriteCatalog'

export type WriteContentGate = 'platform_protected' | 'field_not_agent' | 'confirm_required'

export type WriteContentCheckInput = {
  method: string
  /** Full path including `/api`, e.g. `/api/orgs/Ab12` (without query string). */
  fullPath: string
  body: unknown
  /** Resolved effective org id for this request (after `X-Org-Context` if operator). */
  effectiveOrgId: number
  /** Resolved effective org type code for this request. */
  effectiveOrgType: number
  /** True only when the composed request carries a server-redeemed confirmation marker. */
  confirmed: boolean
}

const OIDC_SECRET_PROVIDERS = new Set<string>([
  'oidc_generic',
  'google_workspace',
  'microsoft_entra',
])

function isRecord(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

function isPlatformTypeValue(v: unknown): boolean {
  return v === PLATFORM_ORG_TYPE_CODE || v === String(PLATFORM_ORG_TYPE_CODE)
}

async function isPlatformOrgSlug(dataSource: DataSource, slug: string): Promise<boolean> {
  if (slug.length === 0) return false
  const org = await dataSource.getRepository(Org).findOne({
    where: { slug },
    select: ['id', 'type'],
  })
  return org?.type === PLATFORM_ORG_TYPE_CODE
}

async function isPlatformHomeUserSlug(dataSource: DataSource, slug: string): Promise<boolean> {
  if (slug.length === 0) return false
  const user = await dataSource.getRepository(User).findOne({
    where: { slug },
    relations: ['org'],
  })
  return user?.org?.type === PLATFORM_ORG_TYPE_CODE
}

async function isPlatformAuthDomainSlug(dataSource: DataSource, slug: string): Promise<boolean> {
  if (slug.length === 0) return false
  const ad = await dataSource.getRepository(AuthDomain).findOne({
    where: { slug },
    relations: ['org'],
  })
  if (ad == null) return false
  if (ad.org?.type === PLATFORM_ORG_TYPE_CODE) return true
  const links = await dataSource.getRepository(AuthDomainOrgMembership).find({
    where: { authDomainId: ad.id },
    relations: ['org'],
  })
  return links.some((l) => l.org?.type === PLATFORM_ORG_TYPE_CODE)
}

async function platformDefaultsModified(dataSource: DataSource, body: unknown): Promise<boolean> {
  if (!isRecord(body)) return false
  const list = Array.isArray(body.featureDefaults)
    ? body.featureDefaults
    : Array.isArray(body.defaults)
      ? body.defaults
      : null
  if (list == null) return false
  const payloadPlatformRows = new Map<string, boolean>()
  for (const row of list) {
    if (!isRecord(row)) continue
    if (Number(row.orgType) !== PLATFORM_ORG_TYPE_CODE) continue
    const roleKey = typeof row.roleKey === 'string' ? row.roleKey : ''
    const featureKey = typeof row.featureKey === 'string' ? row.featureKey : ''
    payloadPlatformRows.set(`${roleKey}:${featureKey}`, row.enabled === true)
  }

  const dbRows = await dataSource.getRepository(FeatureDefault).find({
    where: { orgType: PLATFORM_ORG_TYPE_CODE },
  })
  const dbPlatformRows = new Map<string, boolean>()
  for (const row of dbRows) {
    dbPlatformRows.set(`${row.roleKey}:${row.featureKey}`, row.enabled === true)
  }

  // Only allow the PUT if the Platform rows in the payload match current DB Platform defaults
  // (unchanged pass-through on customer defaults saves). Adding, removing, or changing any
  // Platform row is refused as `platform_protected`.
  if (payloadPlatformRows.size !== dbPlatformRows.size) return true
  for (const [k, v] of dbPlatformRows) {
    if (payloadPlatformRows.get(k) !== v) return true
  }
  return false
}

function hasOidcClientSecret(body: unknown): boolean {
  if (!isRecord(body)) return false
  if ('client_secret' in body && body.client_secret !== undefined) return true
  if ('clientSecret' in body && body.clientSecret !== undefined) return true
  if (isRecord(body.providerConfig)) {
    if ('client_secret' in body.providerConfig && body.providerConfig.client_secret !== undefined) {
      return true
    }
    if ('clientSecret' in body.providerConfig && body.providerConfig.clientSecret !== undefined) {
      return true
    }
  }
  return false
}

/**
 * Shared R12 write content check invoked both pre-composition (in `composedWrite`)
 * and in `assistantBearer.ts` (defense-in-depth after never-agent and before write gates).
 *
 * Returns `null` when allowed, or one of the 3 R12 gates:
 * - `platform_protected`: targets Platform org, Platform-home user, Platform auth domain,
 *   Platform relationship, Platform feature overrides/defaults, or Platform QVR-176 assignments.
 * - `field_not_agent`: org `slug` mutation, OIDC-secret auth-domain create, or `client_secret` patch.
 * - `confirm_required`: confirm-tier route or confirm-tier org PATCH field without confirmation.
 */
export async function checkAssistantWriteContent(
  dataSource: DataSource,
  input: WriteContentCheckInput,
): Promise<WriteContentGate | null> {
  const { method, fullPath, body, effectiveOrgType, confirmed } = input
  const rec = isRecord(body) ? body : null

  // -------------------------------------------------------------------------
  // 1. `platform_protected` checks (R12)
  // -------------------------------------------------------------------------

  // Orgs create / scenario / patch / deactivate / overrides
  if (method === 'POST' && fullPath === '/api/orgs') {
    if (rec != null && isPlatformTypeValue(rec.type)) return 'platform_protected'
  }
  if (method === 'POST' && fullPath === '/api/orgs/from-scenario') {
    if (rec != null) {
      if (isRecord(rec.org) && isPlatformTypeValue(rec.org.type)) return 'platform_protected'
      if (
        typeof rec.parentOrgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.parentOrgSlug))
      ) {
        return 'platform_protected'
      }
      if (Array.isArray(rec.related)) {
        for (const rel of rec.related) {
          if (
            isRecord(rel) &&
            typeof rel.orgSlug === 'string' &&
            (await isPlatformOrgSlug(dataSource, rel.orgSlug))
          ) {
            return 'platform_protected'
          }
        }
      }
    }
  }
  {
    const m =
      matchRouteTemplate('/api/orgs/:slug', fullPath) ??
      matchRouteTemplate('/api/orgs/:slug/feature-access/overrides', fullPath)
    if (m != null && (method === 'PATCH' || method === 'DELETE' || method === 'PUT')) {
      if (await isPlatformOrgSlug(dataSource, m.slug!)) return 'platform_protected'
      if (method === 'PATCH' && rec != null && rec.type !== undefined) {
        if (isPlatformTypeValue(rec.type)) return 'platform_protected'
      }
    }
  }

  // Org relationships (create / patch / delete) with Platform at either end
  if (method === 'POST' && fullPath === '/api/org-relationships') {
    if (rec != null) {
      if (
        typeof rec.sourceOrgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.sourceOrgSlug))
      ) {
        return 'platform_protected'
      }
      if (
        typeof rec.targetOrgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.targetOrgSlug))
      ) {
        return 'platform_protected'
      }
    }
  }
  {
    const m = matchRouteTemplate('/api/org-relationships/:slug', fullPath)
    if (m != null && (method === 'PATCH' || method === 'DELETE')) {
      const rel = await dataSource.getRepository(OrgRelationship).findOne({
        where: { slug: m.slug! },
        relations: ['sourceOrg', 'targetOrg'],
      })
      if (
        rel?.sourceOrg?.type === PLATFORM_ORG_TYPE_CODE ||
        rel?.targetOrg?.type === PLATFORM_ORG_TYPE_CODE
      ) {
        return 'platform_protected'
      }
    }
  }

  // Users create / invite-from-ehr / from-ehr-user / grant-practice-wide
  if (
    method === 'POST' &&
    (fullPath === '/api/users' ||
      fullPath === '/api/users/invite-from-ehr' ||
      fullPath === '/api/users/from-ehr-user' ||
      fullPath === '/api/users/grant-practice-wide')
  ) {
    if (effectiveOrgType === PLATFORM_ORG_TYPE_CODE) return 'platform_protected'
    if (rec != null) {
      const targetSlug =
        typeof rec.orgSlug === 'string'
          ? rec.orgSlug
          : typeof rec.targetOrgSlug === 'string'
            ? rec.targetOrgSlug
            : null
      if (targetSlug != null && (await isPlatformOrgSlug(dataSource, targetSlug))) {
        return 'platform_protected'
      }
    }
  }

  // User PATCH / DELETE / home-org PUT
  {
    const mUser = matchRouteTemplate('/api/users/:slug', fullPath)
    if (mUser != null && (method === 'PATCH' || method === 'DELETE')) {
      if (effectiveOrgType === PLATFORM_ORG_TYPE_CODE) return 'platform_protected'
      if (await isPlatformHomeUserSlug(dataSource, mUser.slug!)) return 'platform_protected'
    }
  }
  {
    const mHome = matchRouteTemplate('/api/users/:slug/home-org', fullPath)
    if (mHome != null && method === 'PUT') {
      if (await isPlatformHomeUserSlug(dataSource, mHome.slug!)) return 'platform_protected'
      if (
        rec != null &&
        typeof rec.orgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.orgSlug))
      ) {
        return 'platform_protected'
      }
      if (
        rec != null &&
        typeof rec.homeOrgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.homeOrgSlug))
      ) {
        return 'platform_protected'
      }
    }
  }

  // User memberships POST / PATCH / DELETE
  {
    const mMemCreate = matchRouteTemplate('/api/users/:slug/memberships', fullPath)
    if (mMemCreate != null && method === 'POST') {
      if (
        rec != null &&
        typeof rec.orgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.orgSlug))
      ) {
        return 'platform_protected'
      }
      if (await isPlatformHomeUserSlug(dataSource, mMemCreate.slug!)) {
        // Adding a customer membership to a Platform user is allowed ONLY if target org is NOT Platform?
        // Wait: R12 says "Grant or revoke Platform admin or Platform memberships" AND
        // "any /api/users or membership write targeting the Platform org or a Platform-home user".
        // Check plan line 252 verbatim:
        // "any /api/users or membership write targeting the Platform org or a Platform-home user
        //  (setting isAdmin, inviting/ensuring into Platform, adding/removing any Platform membership,
        //   moving home org to/from Platform, deactivating/demoting a Platform admin)"
        return 'platform_protected'
      }
    }
  }
  {
    const mMemMut = matchRouteTemplate('/api/users/:slug/memberships/:orgSlug', fullPath)
    if (mMemMut != null && (method === 'PATCH' || method === 'DELETE')) {
      if (await isPlatformOrgSlug(dataSource, mMemMut.orgSlug!)) return 'platform_protected'
      if (await isPlatformHomeUserSlug(dataSource, mMemMut.slug!)) return 'platform_protected'
    }
  }

  // QVR-176 feature assignments (all 3 write paths — refuse for Platform-home users)
  {
    const mFaCreate = matchRouteTemplate(
      '/api/users/:slug/memberships/:orgSlug/feature-assignments',
      fullPath,
    )
    if (mFaCreate != null && method === 'POST') {
      if (await isPlatformOrgSlug(dataSource, mFaCreate.orgSlug!)) return 'platform_protected'
      if (await isPlatformHomeUserSlug(dataSource, mFaCreate.slug!)) return 'platform_protected'
    }
  }
  {
    const mFaPatch =
      matchRouteTemplate('/api/feature-assignments/:slug', fullPath) ??
      matchRouteTemplate('/api/feature-assignments/:slug/revoke', fullPath)
    if (mFaPatch != null && (method === 'PATCH' || method === 'POST')) {
      const assignment = await dataSource.getRepository(UserFeatureAssignment).findOne({
        where: { slug: mFaPatch.slug! },
        relations: ['user', 'user.org'],
      })
      if (assignment?.user?.org?.type === PLATFORM_ORG_TYPE_CODE) {
        return 'platform_protected'
      }
    }
  }

  // Global feature defaults PUT — refuse if any Platform (orgType = 0) row differs from DB
  if (method === 'PUT' && fullPath === '/api/internal/feature-access/defaults') {
    if (await platformDefaultsModified(dataSource, body)) return 'platform_protected'
  }

  // Apply template POST — refuse if any slug in `orgSlugs` resolves to the Platform org
  if (method === 'POST' && fullPath === '/api/internal/feature-access/apply-template') {
    if (rec != null && Array.isArray(rec.orgSlugs)) {
      for (const slug of rec.orgSlugs) {
        if (typeof slug === 'string' && (await isPlatformOrgSlug(dataSource, slug))) {
          return 'platform_protected'
        }
      }
    }
  }

  // Auth domains create / patch / verify / memberships targeting Platform
  {
    const mAdCreate = matchRouteTemplate('/api/orgs/:orgSlug/auth-domains', fullPath)
    if (mAdCreate != null && method === 'POST') {
      if (await isPlatformOrgSlug(dataSource, mAdCreate.orgSlug!)) return 'platform_protected'
    }
    if (method === 'POST' && fullPath === '/api/auth-domains') {
      if (effectiveOrgType === PLATFORM_ORG_TYPE_CODE) return 'platform_protected'
      if (
        rec != null &&
        typeof rec.orgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.orgSlug))
      ) {
        return 'platform_protected'
      }
    }
  }
  {
    const mAdSlug =
      matchRouteTemplate('/api/auth-domains/:slug', fullPath) ??
      matchRouteTemplate('/api/auth-domains/:slug/verify', fullPath) ??
      matchRouteTemplate('/api/auth-domains/:slug/memberships', fullPath) ??
      matchRouteTemplate('/api/auth-domains/:slug/memberships/:orgSlug', fullPath)
    if (mAdSlug != null && method !== 'GET') {
      if (await isPlatformAuthDomainSlug(dataSource, mAdSlug.slug!)) return 'platform_protected'
      if (mAdSlug.orgSlug != null && (await isPlatformOrgSlug(dataSource, mAdSlug.orgSlug))) {
        return 'platform_protected'
      }
      if (
        rec != null &&
        typeof rec.orgSlug === 'string' &&
        (await isPlatformOrgSlug(dataSource, rec.orgSlug))
      ) {
        return 'platform_protected'
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. `field_not_agent` checks (R12)
  // -------------------------------------------------------------------------

  // Org PATCH carrying `slug`
  {
    const mOrgPatch = matchRouteTemplate('/api/orgs/:slug', fullPath)
    if (mOrgPatch != null && method === 'PATCH' && rec != null) {
      if ('slug' in rec && rec.slug !== undefined) return 'field_not_agent'
    }
  }

  // Auth domain create for OIDC-secret providers (both `/api/orgs/:orgSlug/auth-domains` and `/api/auth-domains`)
  if (
    method === 'POST' &&
    (fullPath === '/api/auth-domains' ||
      matchRouteTemplate('/api/orgs/:orgSlug/auth-domains', fullPath) != null)
  ) {
    if (rec != null) {
      const providerType = typeof rec.providerType === 'string' ? rec.providerType : ''
      if (OIDC_SECRET_PROVIDERS.has(providerType)) return 'field_not_agent'
      if (hasOidcClientSecret(rec)) return 'field_not_agent'
    }
  }

  // Auth domain PATCH carrying `client_secret` / `clientSecret`
  if (method === 'PATCH' && matchRouteTemplate('/api/auth-domains/:slug', fullPath) != null) {
    if (hasOidcClientSecret(rec)) return 'field_not_agent'
  }

  // -------------------------------------------------------------------------
  // 3. `confirm_required` checks (R9, R12)
  // -------------------------------------------------------------------------
  const matched = findWriteCatalogMatch(method, fullPath)
  if (matched != null && !confirmed) {
    const { entry } = matched
    if (entry.tier === 'confirm') {
      const isAllowedDryRun = entry.allowDryRunWithoutConfirm === true && rec?.dryRun === true
      if (!isAllowedDryRun) {
        return 'confirm_required'
      }
    }
    if (entry.confirmFields != null && rec != null) {
      for (const field of entry.confirmFields) {
        if (field in rec && rec[field] !== undefined) {
          return 'confirm_required'
        }
      }
    }
  }

  return null
}

/**
 * Helper to resolve effective org type when running `checkAssistantWriteContent`
 * from a principal + optional `xOrgContext` slug (pre-composition).
 */
export async function resolveEffectiveOrgForContentCheck(
  dataSource: DataSource,
  principal: Principal,
  xOrgContext?: string,
): Promise<{ effectiveOrgId: number; effectiveOrgType: number }> {
  if (xOrgContext != null && xOrgContext.length > 0 && xOrgContext !== principal.orgSlug) {
    const org = await dataSource.getRepository(Org).findOne({
      where: { slug: xOrgContext, deactivatedAt: IsNull() },
      select: ['id', 'type'],
    })
    if (org != null) {
      return { effectiveOrgId: org.id, effectiveOrgType: org.type }
    }
  }
  return {
    effectiveOrgId: principal.effectiveOrgId,
    effectiveOrgType: principal.effectiveOrgType,
  }
}
