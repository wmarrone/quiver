import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type { AuthDomainMembershipListResponse, AuthDomainMembershipResponse } from '@quiver/types'
import {
  createAuthDomainMembershipRequestSchema,
  patchAuthDomainMembershipRequestSchema,
} from '@quiver/types'
import { AuthDomain } from '../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../entities/AuthDomainOrgMembership'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { problems } from '../middleware/problemFactories'
import { parseBody } from '../util/zodBody'
import { requirePrincipal } from '../util/principal'
import { parseResourceSlugParam, requireSlugParam } from '../util/resourceSlug'
import { clearPrimaryForJit } from '../services/authDomains/AuthDomainMembershipService'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'

class PrimaryRequiresJitError extends Error {
  override readonly name = 'PrimaryRequiresJitError'
}

class OwnerMembershipImmutableError extends Error {
  override readonly name = 'OwnerMembershipImmutableError'
}

function auditW(req: Request): AuditLogWriter {
  return (req as Request & { audit: AuditLogWriter }).audit
}

async function loadActiveAuthDomain(
  dataSource: DataSource,
  slug: string,
  res: Response,
): Promise<AuthDomain | null> {
  const ad = await dataSource
    .getRepository(AuthDomain)
    .findOne({ where: { slug, deactivatedAt: IsNull() } })
  if (ad == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Auth domain not found')
    return null
  }
  return ad
}

function toMembershipResponse(m: AuthDomainOrgMembership, org: Org): AuthDomainMembershipResponse {
  return {
    orgId: m.orgId,
    orgSlug: org.slug,
    orgName: org.name,
    isOwner: m.isOwner,
    jitEnabled: m.jitEnabled,
    isPrimaryForJit: m.isPrimaryForJit,
    createdAt: m.createdAt.toISOString(),
  }
}

export function createAuthDomainMembershipController(dataSource: DataSource): {
  list: RequestHandler
  create: RequestHandler
  patch: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const ad = await loadActiveAuthDomain(dataSource, slug, res)
      if (ad == null) {
        return
      }
      const rows = await dataSource
        .getRepository(AuthDomainOrgMembership)
        .find({ where: { authDomainId: ad.id }, order: { isOwner: 'DESC', createdAt: 'ASC' } })
      const orgIds = rows.map((r) => r.orgId)
      const orgs =
        orgIds.length === 0
          ? []
          : await dataSource.getRepository(Org).find({ where: { id: In(orgIds) } })
      const orgById = new Map(orgs.map((o) => [o.id, o]))
      const memberships = rows
        .map((m) => {
          const org = orgById.get(m.orgId)
          return org != null ? toMembershipResponse(m, org) : null
        })
        .filter((r): r is AuthDomainMembershipResponse => r != null)
      const body: AuthDomainMembershipListResponse = { memberships }
      res.json(body)
    },

    create: async (req, res) => {
      const slug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (slug == null) {
        return
      }
      const ad = await loadActiveAuthDomain(dataSource, slug, res)
      if (ad == null) {
        return
      }
      const parsed = parseBody(req.body, createAuthDomainMembershipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const org = await dataSource
        .getRepository(Org)
        .findOne({ where: { slug: parsed.value.orgSlug, deactivatedAt: IsNull() } })
      if (org == null) {
        problems.orgNotFound(res)
        return
      }
      if (org.id === ad.orgId) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Conflict',
          'The owning organization is already a member of this auth domain',
        )
        return
      }
      const existing = await dataSource.getRepository(AuthDomainOrgMembership).findOne({
        where: { authDomainId: ad.id, orgId: org.id },
      })
      if (existing != null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Conflict',
          'Organization is already eligible for this auth domain',
        )
        return
      }

      const jitEnabled = parsed.value.jitEnabled ?? false
      const wantsPrimary = parsed.value.isPrimaryForJit === true
      if (wantsPrimary && !jitEnabled) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'isPrimaryForJit requires jitEnabled on this membership',
        )
        return
      }
      const p = requirePrincipal(req)
      const audit = auditW(req)

      const saved = await dataSource.transaction(async (em) => {
        if (wantsPrimary) {
          await clearPrimaryForJit(em, ad.id)
        }
        const m = em.getRepository(AuthDomainOrgMembership).create({
          authDomainId: ad.id,
          orgId: org.id,
          isOwner: false,
          jitEnabled,
          isPrimaryForJit: wantsPrimary,
        })
        return em.getRepository(AuthDomainOrgMembership).save(m)
      })

      await audit.log(
        {
          action: 'AUTH_DOMAIN_MEMBERSHIP_ADDED',
          resourceType: 'auth_domain',
          resourceId: ad.id,
          details: {
            authDomainSlug: ad.slug,
            orgSlug: org.slug,
            jitEnabled: saved.jitEnabled,
            isPrimaryForJit: saved.isPrimaryForJit,
          },
        },
        p,
      )

      res.status(201).json(toMembershipResponse(saved, org))
    },

    patch: async (req, res) => {
      const authDomainSlug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (authDomainSlug == null) {
        return
      }
      const orgSlugParsed = parseResourceSlugParam(req.params['orgSlug'])
      if (orgSlugParsed === 'invalid' || orgSlugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Organization slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const ad = await loadActiveAuthDomain(dataSource, authDomainSlug, res)
      if (ad == null) {
        return
      }
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: orgSlugParsed, deactivatedAt: IsNull() },
      })
      if (org == null) {
        problems.orgNotFound(res)
        return
      }
      const parsed = parseBody(req.body, patchAuthDomainMembershipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      if (parsed.value.jitEnabled == null && parsed.value.isPrimaryForJit == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'No fields to update')
        return
      }

      const p = requirePrincipal(req)
      const audit = auditW(req)

      let saved: {
        row: AuthDomainOrgMembership
        changed: string[]
        before: { jitEnabled: boolean; isPrimaryForJit: boolean }
      } | null = null
      try {
        saved = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(AuthDomainOrgMembership)
          const row = await repo.findOne({ where: { authDomainId: ad.id, orgId: org.id } })
          if (row == null) {
            return null
          }
          if (row.isOwner) {
            throw new OwnerMembershipImmutableError()
          }
          const before = {
            jitEnabled: row.jitEnabled,
            isPrimaryForJit: row.isPrimaryForJit,
          }
          const changed: string[] = []
          if (parsed.value.jitEnabled != null) {
            row.jitEnabled = parsed.value.jitEnabled
            changed.push('jitEnabled')
            if (!row.jitEnabled && row.isPrimaryForJit) {
              row.isPrimaryForJit = false
              changed.push('isPrimaryForJit')
            }
          }
          if (parsed.value.isPrimaryForJit != null) {
            if (parsed.value.isPrimaryForJit && !row.jitEnabled) {
              throw new PrimaryRequiresJitError()
            }
            if (parsed.value.isPrimaryForJit) {
              await clearPrimaryForJit(em, ad.id, row.orgId)
              row.isPrimaryForJit = true
            } else {
              row.isPrimaryForJit = false
            }
            if (!changed.includes('isPrimaryForJit')) {
              changed.push('isPrimaryForJit')
            }
          }
          await repo.save(row)
          return { row, changed, before }
        })
      } catch (e) {
        if (e instanceof PrimaryRequiresJitError) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'isPrimaryForJit requires jitEnabled on this membership',
          )
          return
        }
        if (e instanceof OwnerMembershipImmutableError) {
          sendProblem(
            res,
            422,
            PROBLEM_TYPES.badRequest,
            'Unprocessable',
            'Owner JIT flags are controlled by the auth domain master switch (allowJitProvisioning)',
          )
          return
        }
        throw e
      }

      if (saved == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Membership not found')
        return
      }

      const { row, changed, before } = saved
      await audit.log(
        {
          action: 'AUTH_DOMAIN_MEMBERSHIP_UPDATED',
          resourceType: 'auth_domain',
          resourceId: ad.id,
          details: {
            authDomainSlug: ad.slug,
            orgSlug: org.slug,
            changed,
            before,
            after: {
              jitEnabled: row.jitEnabled,
              isPrimaryForJit: row.isPrimaryForJit,
            },
          },
        },
        p,
      )
      res.json(toMembershipResponse(row, org))
    },

    remove: async (req, res) => {
      const authDomainSlug = requireSlugParam(req, res, 'Auth domain', 'format-only')
      if (authDomainSlug == null) {
        return
      }
      const orgSlugParsed = parseResourceSlugParam(req.params['orgSlug'])
      if (orgSlugParsed === 'invalid' || orgSlugParsed == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid slug',
          'Organization slug must be 1–24 alphanumeric characters',
        )
        return
      }
      const ad = await loadActiveAuthDomain(dataSource, authDomainSlug, res)
      if (ad == null) {
        return
      }
      const org = await dataSource.getRepository(Org).findOne({ where: { slug: orgSlugParsed } })
      if (org == null) {
        problems.orgNotFound(res)
        return
      }
      const row = await dataSource.getRepository(AuthDomainOrgMembership).findOne({
        where: { authDomainId: ad.id, orgId: org.id },
      })
      if (row == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Membership not found')
        return
      }
      if (row.isOwner) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          'Conflict',
          'Cannot remove the owning organization from an auth domain',
        )
        return
      }

      const p = requirePrincipal(req)
      const audit = auditW(req)
      const before = {
        jitEnabled: row.jitEnabled,
        isPrimaryForJit: row.isPrimaryForJit,
      }
      await dataSource.getRepository(AuthDomainOrgMembership).delete({
        authDomainId: ad.id,
        orgId: org.id,
      })
      await audit.log(
        {
          action: 'AUTH_DOMAIN_MEMBERSHIP_REMOVED',
          resourceType: 'auth_domain',
          resourceId: ad.id,
          details: { authDomainSlug: ad.slug, orgSlug: org.slug, before },
        },
        p,
      )
      res.status(204).end()
    },
  }
}
