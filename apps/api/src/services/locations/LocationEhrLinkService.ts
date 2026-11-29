import type { DataSource, EntityManager } from 'typeorm'
import type { LocationEhrLinkResponse } from '@quiver/types'
import { Location } from '../../entities/Location'
import { LocationEhrLink } from '../../entities/LocationEhrLink'
import type { Org } from '../../entities/Org'
import { findCdrPrimaryLocationLink } from './findCdrPrimaryLocationLink'

export class LocationEhrLinkConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LocationEhrLinkConflictError'
  }
}

export class LocationEhrLinkService {
  constructor(private readonly dataSource: DataSource) {}

  async listForOrg(orgId: number): Promise<LocationEhrLinkResponse[]> {
    const links = await this.dataSource.getRepository(LocationEhrLink).find({
      where: { orgId },
      order: { createdAt: 'ASC', id: 'ASC' },
    })
    if (links.length === 0) return []
    const locations = await this.dataSource.getRepository(Location).find({
      where: links.map((l) => ({ id: l.locationId })),
      select: ['id', 'slug'],
    })
    const slugById = new Map(locations.map((l) => [l.id, l.slug]))
    return links.map((link) => ({
      slug: link.slug,
      locationSlug: slugById.get(link.locationId) ?? '',
      ehrId: link.ehrId,
      ehrName: link.ehrName,
      isCdrPrimary: link.isCdrPrimary,
      deactivatedAt: link.deactivatedAt != null ? link.deactivatedAt.toISOString() : null,
    }))
  }

  async attach(opts: {
    org: Org
    location: Location
    ehrId?: string
    sourceLocationSlug?: string
  }): Promise<LocationEhrLink> {
    const ehrId = await this.resolveAttachEhrId(opts)
    const existingOnLocation = await this.dataSource.getRepository(LocationEhrLink).findOne({
      where: {
        orgId: opts.org.id,
        ehrSystem: opts.org.ehrSystem!,
        ehrId,
        locationId: opts.location.id,
      },
    })
    if (existingOnLocation != null) {
      throw new LocationEhrLinkConflictError('This location already has this EHR clinic id')
    }

    const primary = await findCdrPrimaryLocationLink(
      this.dataSource.manager,
      opts.org.id,
      opts.org.ehrSystem!,
      ehrId,
    )

    const link = this.dataSource.getRepository(LocationEhrLink).create({
      orgId: opts.org.id,
      locationId: opts.location.id,
      ehrSystem: opts.org.ehrSystem!,
      ehrId,
      sourceCaptureId: primary?.sourceCaptureId ?? null,
      ehrName: primary?.ehrName ?? null,
      ehrUpdatedAt: primary?.ehrUpdatedAt ?? null,
      ehrCreatedAt: primary?.ehrCreatedAt ?? null,
      deactivatedAt: primary?.deactivatedAt ?? null,
      isCdrPrimary: false,
    })
    return this.dataSource.getRepository(LocationEhrLink).save(link)
  }

  async setCdrPrimary(opts: {
    org: Org
    location: Location
    link: LocationEhrLink
  }): Promise<{ saved: LocationEhrLink; previousPrimaryLinkSlug: string | null }> {
    if (opts.link.locationId !== opts.location.id || opts.link.orgId !== opts.org.id) {
      throw new LocationEhrLinkConflictError('EHR link does not belong to this location')
    }
    let previousPrimaryLinkSlug: string | null = null
    await this.dataSource.transaction(async (manager) => {
      const prev = await manager.getRepository(LocationEhrLink).findOne({
        where: {
          orgId: opts.org.id,
          ehrSystem: opts.link.ehrSystem,
          ehrId: opts.link.ehrId,
          isCdrPrimary: true,
        },
        select: ['id', 'slug'],
      })
      previousPrimaryLinkSlug = prev != null && prev.id !== opts.link.id ? prev.slug : null
      await manager
        .getRepository(LocationEhrLink)
        .createQueryBuilder()
        .update(LocationEhrLink)
        .set({ isCdrPrimary: false })
        .where('org_id = :orgId', { orgId: opts.org.id })
        .andWhere('ehr_system = :ehrSystem', { ehrSystem: opts.link.ehrSystem })
        .andWhere('ehr_id = :ehrId', { ehrId: opts.link.ehrId })
        .andWhere('is_cdr_primary = :primary', { primary: true })
        .execute()
      opts.link.isCdrPrimary = true
      await manager.getRepository(LocationEhrLink).save(opts.link)
    })
    return { saved: opts.link, previousPrimaryLinkSlug }
  }

  private async resolveAttachEhrId(opts: {
    org: Org
    ehrId?: string
    sourceLocationSlug?: string
  }): Promise<string> {
    if (opts.ehrId != null && opts.ehrId.trim().length > 0) {
      return opts.ehrId.trim()
    }
    if (opts.sourceLocationSlug == null) {
      throw new LocationEhrLinkConflictError('ehrId is required')
    }
    const source = await this.dataSource.getRepository(Location).findOne({
      where: { slug: opts.sourceLocationSlug, orgId: opts.org.id },
    })
    if (source == null) {
      throw new LocationEhrLinkConflictError('Source location not found')
    }
    const sourceLinks = await this.dataSource.getRepository(LocationEhrLink).find({
      where: { orgId: opts.org.id, locationId: source.id },
    })
    const clinicIds = [...new Set(sourceLinks.map((l) => l.ehrId))]
    if (clinicIds.length !== 1) {
      throw new LocationEhrLinkConflictError(
        'Source location has more than one clinic id; pass ehrId',
      )
    }
    const primary =
      sourceLinks.find((l) => l.isCdrPrimary) ??
      (await findCdrPrimaryLocationLink(
        this.dataSource.manager,
        opts.org.id,
        opts.org.ehrSystem!,
        clinicIds[0]!,
      ))
    return primary?.ehrId ?? clinicIds[0]!
  }
}

export function toLocationEhrLinkResponse(
  link: LocationEhrLink,
  locationSlug: string,
): LocationEhrLinkResponse {
  return {
    slug: link.slug,
    locationSlug,
    ehrId: link.ehrId,
    ehrName: link.ehrName,
    isCdrPrimary: link.isCdrPrimary,
    deactivatedAt: link.deactivatedAt != null ? link.deactivatedAt.toISOString() : null,
  }
}

export async function loadLocationInOrg(
  manager: Pick<EntityManager, 'getRepository'> | DataSource,
  orgId: number,
  locationSlug: string,
): Promise<Location | null> {
  return manager.getRepository(Location).findOne({ where: { slug: locationSlug, orgId } })
}
