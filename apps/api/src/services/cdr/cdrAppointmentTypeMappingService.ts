import { IsNull, type DataSource } from 'typeorm'
import type {
  CdrAppointmentTypeMappingListResponse,
  CdrAppointmentTypeMappingRow,
  QuiverAppointmentTypeKey,
} from '@quiver/types'
import { CdrAppointmentType } from '../../entities/CdrAppointmentType'

function rowToResponse(type: CdrAppointmentType): CdrAppointmentTypeMappingRow {
  return {
    slug: type.slug,
    name: type.name,
    color: type.color,
    defaultDurationSeconds: type.defaultDurationSeconds,
    quiverAppointmentTypeKey: type.quiverAppointmentTypeKey as QuiverAppointmentTypeKey | null,
  }
}

export class CdrAppointmentTypeMappingService {
  constructor(private readonly dataSource: DataSource) {}

  async listForOrg(orgId: number): Promise<CdrAppointmentTypeMappingListResponse> {
    const types = await this.dataSource.getRepository(CdrAppointmentType).find({
      where: { orgId, deactivatedAt: IsNull() },
      order: { name: 'ASC', slug: 'ASC' },
    })
    const rows = types.map(rowToResponse)
    return {
      types: rows,
      mappedCount: rows.filter((row) => row.quiverAppointmentTypeKey != null).length,
      totalCount: rows.length,
    }
  }

  async updateMapping(
    orgId: number,
    typeSlug: string,
    quiverAppointmentTypeKey: QuiverAppointmentTypeKey | null,
  ): Promise<CdrAppointmentTypeMappingRow | null> {
    const repo = this.dataSource.getRepository(CdrAppointmentType)
    const existing = await repo.findOne({
      where: { orgId, slug: typeSlug, deactivatedAt: IsNull() },
    })
    if (existing == null) {
      return null
    }
    existing.quiverAppointmentTypeKey = quiverAppointmentTypeKey
    const saved = await repo.save(existing)
    return rowToResponse(saved)
  }
}

export function createCdrAppointmentTypeMappingService(
  dataSource: DataSource,
): CdrAppointmentTypeMappingService {
  return new CdrAppointmentTypeMappingService(dataSource)
}
