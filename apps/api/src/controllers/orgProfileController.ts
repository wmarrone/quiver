import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource } from 'typeorm'
import type { EntityStructureKey, OrgOperationalProfileResponse } from '@quiver/types'
import {
  ENTITY_STRUCTURE_BY_CODE,
  ENTITY_STRUCTURE_BY_KEY,
  patchOrgProfileRequestSchema,
} from '@quiver/types'
import { Contact } from '../entities/Contact'
import { OrgOperationalProfile } from '../entities/OrgOperationalProfile'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveMasterDataScopeOrgIds } from '../services/masterData/resolveMasterDataScope'
import { parseBody, orgProfilePatchBodyLegacyKeys } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { applyPatchFields } from '../util/patch'
import type { Principal } from '../types/principal'

function emptyProfileResponse(orgId: number): OrgOperationalProfileResponse {
  return {
    id: null,
    slug: null,
    orgId,
    legalNames: [],
    dbaNames: [],
    taxId: null,
    entityStructure: null,
    yearFounded: null,
    hqAddressLine1: null,
    hqAddressLine2: null,
    hqCity: null,
    hqState: null,
    hqPostalCode: null,
    hqCountry: 'US',
    acquisitionDate: null,
    notes: null,
    ownerContactSlug: null,
    primaryContactSlug: null,
    deactivatedAt: null,
    createdAt: null,
    updatedAt: null,
  }
}

function profileToResponse(
  row: OrgOperationalProfile,
  ownerContactSlug: string | null,
  primaryContactSlug: string | null,
): OrgOperationalProfileResponse {
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    legalNames: row.legalNames ?? [],
    dbaNames: row.dbaNames ?? [],
    taxId: row.taxId,
    entityStructure:
      row.entityStructure != null
        ? ((ENTITY_STRUCTURE_BY_CODE.get(row.entityStructure)?.key as
            | EntityStructureKey
            | undefined) ?? null)
        : null,
    yearFounded: row.yearFounded,
    hqAddressLine1: row.hqAddressLine1,
    hqAddressLine2: row.hqAddressLine2,
    hqCity: row.hqCity,
    hqState: row.hqState,
    hqPostalCode: row.hqPostalCode,
    hqCountry: row.hqCountry ?? 'US',
    acquisitionDate: row.acquisitionDate,
    notes: row.notes,
    ownerContactSlug,
    primaryContactSlug,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

async function loadContactSlugMap(
  dataSource: DataSource,
  ids: readonly (number | null)[],
): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter((id): id is number => id != null))]
  if (unique.length === 0) {
    return new Map()
  }
  const contacts = await dataSource.getRepository(Contact).find({
    where: { id: In(unique) },
    select: ['id', 'slug'],
  })
  return new Map(contacts.map((c) => [c.id, c.slug]))
}

/**
 * Resolves a contact slug within the caller's visible master-data scope.
 * Returns `{ id, slug }` when found, `null` when clearing, or `undefined` after sending 404.
 *
 * A deactivated contact is only accepted when it is already the stored value
 * (`currentContactId`) — i.e. re-submitting an unchanged assignment is a no-op, so a
 * profile is never rendered un-saveable just because a referenced contact was later
 * deactivated. Assigning a *new* deactivated contact is still rejected.
 */
async function resolveScopedContact(
  dataSource: DataSource,
  scopeOrgIds: number[],
  slug: string | null | undefined,
  currentContactId: number | null,
  res: Response,
): Promise<{ id: number; slug: string } | null | undefined> {
  if (slug == null) {
    return null
  }
  const contact = await dataSource.getRepository(Contact).findOne({
    where: { slug, orgId: In(scopeOrgIds) },
    select: ['id', 'slug', 'deactivatedAt'],
  })
  if (contact == null) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
    return undefined
  }
  if (contact.deactivatedAt != null && contact.id !== currentContactId) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Contact not found')
    return undefined
  }
  return { id: contact.id, slug: contact.slug }
}

function stringArraysEqual(a: string[] | null, b: string[] | null): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) {
    return false
  }
  return left.every((v, i) => v === right[i])
}

export function createOrgProfileController(dataSource: DataSource): {
  get: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const row = await dataSource.getRepository(OrgOperationalProfile).findOne({
        where: { orgId: p.effectiveOrgId },
      })
      if (row == null || row.deactivatedAt != null) {
        res.json(emptyProfileResponse(p.effectiveOrgId))
        return
      }
      const slugById = await loadContactSlugMap(dataSource, [
        row.ownerContactId,
        row.primaryContactId,
      ])
      res.json(
        profileToResponse(
          row,
          row.ownerContactId != null ? (slugById.get(row.ownerContactId) ?? null) : null,
          row.primaryContactId != null ? (slugById.get(row.primaryContactId) ?? null) : null,
        ),
      )
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const parsed = parseBody(req.body, patchOrgProfileRequestSchema, {
        baseLegacyKeys: orgProfilePatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const repo = dataSource.getRepository(OrgOperationalProfile)
      let row = await repo.findOne({ where: { orgId: p.effectiveOrgId } })
      const isCreate = row == null
      if (row == null) {
        row = repo.create({
          orgId: p.effectiveOrgId,
          legalNames: null,
          dbaNames: null,
          taxId: null,
          entityStructure: null,
          yearFounded: null,
          hqAddressLine1: null,
          hqAddressLine2: null,
          hqCity: null,
          hqState: null,
          hqPostalCode: null,
          hqCountry: 'US',
          acquisitionDate: null,
          notes: null,
          ownerContactId: null,
          primaryContactId: null,
          deactivatedAt: null,
        })
      } else if (row.deactivatedAt != null) {
        row.deactivatedAt = null
      }
      // Narrowed for TypeScript after the create branch.
      const profile = row

      // Only fields whose value actually changes are recorded in `changed[]` (and thus
      // audited). The web form submits a full body every save, so an unconditional
      // diff would otherwise mark every field as changed on each no-op save.
      const changed: string[] = []
      let knownOwnerSlug: string | null | undefined
      let knownPrimarySlug: string | null | undefined

      if ('legalNames' in v) {
        const next = v.legalNames ?? null
        if (!stringArraysEqual(profile.legalNames, next)) {
          profile.legalNames = next
          changed.push('legalNames')
        }
      }
      if ('dbaNames' in v) {
        const next = v.dbaNames ?? null
        if (!stringArraysEqual(profile.dbaNames, next)) {
          profile.dbaNames = next
          changed.push('dbaNames')
        }
      }
      if ('entityStructure' in v) {
        const next =
          v.entityStructure != null
            ? (ENTITY_STRUCTURE_BY_KEY.get(v.entityStructure)?.code ?? null)
            : null
        if (next !== profile.entityStructure) {
          profile.entityStructure = next
          changed.push('entityStructure')
        }
      }
      if ('yearFounded' in v) {
        const next = v.yearFounded ?? null
        if (next !== profile.yearFounded) {
          profile.yearFounded = next
          changed.push('yearFounded')
        }
      }
      if ('acquisitionDate' in v) {
        const next = v.acquisitionDate ?? null
        if (next !== profile.acquisitionDate) {
          profile.acquisitionDate = next
          changed.push('acquisitionDate')
        }
      }

      applyPatchFields(
        profile,
        v as Partial<
          Record<
            | 'taxId'
            | 'hqAddressLine1'
            | 'hqAddressLine2'
            | 'hqCity'
            | 'hqState'
            | 'hqPostalCode'
            | 'hqCountry'
            | 'notes',
            string | null | undefined
          >
        >,
        [
          'taxId',
          'hqAddressLine1',
          'hqAddressLine2',
          'hqCity',
          'hqState',
          'hqPostalCode',
          'hqCountry',
          'notes',
        ],
        'ifValueChanged',
        changed,
      )

      if ('ownerContactSlug' in v || 'primaryContactSlug' in v) {
        const scopeOrgIds = await resolveMasterDataScopeOrgIds(dataSource, p.effectiveOrgId)
        if ('ownerContactSlug' in v) {
          const resolved = await resolveScopedContact(
            dataSource,
            scopeOrgIds,
            v.ownerContactSlug,
            profile.ownerContactId,
            res,
          )
          if (resolved === undefined) {
            return
          }
          const nextId = resolved?.id ?? null
          knownOwnerSlug = resolved?.slug ?? null
          if (nextId !== profile.ownerContactId) {
            profile.ownerContactId = nextId
            changed.push('ownerContactSlug')
          }
        }
        if ('primaryContactSlug' in v) {
          const resolved = await resolveScopedContact(
            dataSource,
            scopeOrgIds,
            v.primaryContactSlug,
            profile.primaryContactId,
            res,
          )
          if (resolved === undefined) {
            return
          }
          const nextId = resolved?.id ?? null
          knownPrimarySlug = resolved?.slug ?? null
          if (nextId !== profile.primaryContactId) {
            profile.primaryContactId = nextId
            changed.push('primaryContactSlug')
          }
        }
      }

      try {
        await repo.save(profile)
      } catch (e) {
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate profile',
            'An operational profile already exists for this organization; retry the request.',
          )
          return
        }
        throw e
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit && changed.length > 0) {
        await audit.log(
          {
            action: isCreate
              ? 'ORG_OPERATIONAL_PROFILE_CREATED'
              : 'ORG_OPERATIONAL_PROFILE_UPDATED',
            resourceType: 'org_operational_profile',
            resourceId: profile.id,
            details: { changed, slug: profile.slug },
          },
          p,
        )
      }

      const slugById = await loadContactSlugMap(dataSource, [
        profile.ownerContactId,
        profile.primaryContactId,
      ])
      const ownerSlug =
        knownOwnerSlug !== undefined
          ? knownOwnerSlug
          : profile.ownerContactId != null
            ? (slugById.get(profile.ownerContactId) ?? null)
            : null
      const primarySlug =
        knownPrimarySlug !== undefined
          ? knownPrimarySlug
          : profile.primaryContactId != null
            ? (slugById.get(profile.primaryContactId) ?? null)
            : null

      res.status(isCreate ? 201 : 200).json(profileToResponse(profile, ownerSlug, primarySlug))
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(OrgOperationalProfile)
      const row = await repo.findOne({ where: { orgId: p.effectiveOrgId } })
      if (row == null || row.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Operational profile not found')
        return
      }
      row.deactivatedAt = new Date()
      await repo.save(row)

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'ORG_OPERATIONAL_PROFILE_DEACTIVATED',
            resourceType: 'org_operational_profile',
            resourceId: row.id,
            details: { slug: row.slug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
