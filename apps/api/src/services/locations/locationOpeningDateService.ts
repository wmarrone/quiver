import { type DataSource, IsNull } from 'typeorm'
import { CdrVisit } from '../../entities/CdrVisit'
import { Location } from '../../entities/Location'

export type LocationOpeningContext = {
  locationId: number
  locationSlug: string
  locationName: string
  openedOn: string | null
  effectiveOpenedOn: string | null
}

export function utcMonthStartFromDate(input: Date | string): string {
  const d = typeof input === 'string' ? new Date(`${input.slice(0, 10)}T00:00:00.000Z`) : input
  const year = d.getUTCFullYear()
  const month = String(d.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}-01`
}

export function resolveEffectiveOpenedOn(
  storedOpenedOn: string | null,
  firstScheduledAt: Date | null,
): string | null {
  if (storedOpenedOn != null && storedOpenedOn.length > 0) {
    return utcMonthStartFromDate(storedOpenedOn)
  }
  if (firstScheduledAt != null) {
    return utcMonthStartFromDate(firstScheduledAt)
  }
  return null
}

export async function loadFirstScheduledAtByLocationId(
  dataSource: DataSource,
  orgId: number,
  locationIds: readonly number[],
): Promise<Map<number, Date>> {
  if (locationIds.length === 0) {
    return new Map()
  }

  const rows = await dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('v')
    .select('v.locationId', 'locationId')
    .addSelect('MIN(v.scheduledAt)', 'firstScheduledAt')
    .where('v.orgId = :orgId', { orgId })
    .andWhere('v.locationId IN (:...locationIds)', { locationIds })
    .andWhere('v.deactivatedAt IS NULL')
    .andWhere('v.scheduledAt IS NOT NULL')
    .groupBy('v.locationId')
    .getRawMany<{ locationId: number; firstScheduledAt: Date | string }>()

  const map = new Map<number, Date>()
  for (const row of rows) {
    if (row.firstScheduledAt == null) {
      continue
    }
    const parsed =
      row.firstScheduledAt instanceof Date ? row.firstScheduledAt : new Date(row.firstScheduledAt)
    if (!Number.isNaN(parsed.getTime())) {
      map.set(Number(row.locationId), parsed)
    }
  }
  return map
}

export async function persistCalculatedOpenedOnIfMissing(
  dataSource: DataSource,
  orgId: number,
  locations: readonly Location[],
  firstScheduledByLocationId: ReadonlyMap<number, Date>,
): Promise<void> {
  const repo = dataSource.getRepository(Location)

  for (const location of locations) {
    if (location.openedOn != null && location.openedOn.length > 0) {
      continue
    }

    const calculated = resolveEffectiveOpenedOn(
      null,
      firstScheduledByLocationId.get(location.id) ?? null,
    )
    if (calculated == null) {
      continue
    }

    const result = await repo.update(
      { id: location.id, orgId, openedOn: IsNull() },
      { openedOn: calculated },
    )
    if ((result.affected ?? 0) > 0) {
      location.openedOn = calculated
    }
  }
}

export async function buildLocationOpeningContext(
  dataSource: DataSource,
  orgId: number,
  locations: readonly Location[],
  opts: { persistIfMissing?: boolean } = {},
): Promise<LocationOpeningContext[]> {
  const firstScheduledByLocationId = await loadFirstScheduledAtByLocationId(
    dataSource,
    orgId,
    locations.map((location) => location.id),
  )

  if (opts.persistIfMissing === true) {
    await persistCalculatedOpenedOnIfMissing(dataSource, orgId, locations, firstScheduledByLocationId)
  }

  return locations.map((location) => {
    const firstScheduledAt = firstScheduledByLocationId.get(location.id) ?? null
    return {
      locationId: location.id,
      locationSlug: location.slug,
      locationName: location.name,
      openedOn: location.openedOn,
      effectiveOpenedOn: resolveEffectiveOpenedOn(location.openedOn, firstScheduledAt),
    }
  })
}

export function findLocationOpeningContext(
  contexts: readonly LocationOpeningContext[],
  locationSlug: string,
): LocationOpeningContext | null {
  return contexts.find((context) => context.locationSlug === locationSlug) ?? null
}
