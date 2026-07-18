import { IsNull, type DataSource } from 'typeorm'
import type {
  CdrAppointmentTypeMappingListResponse,
  CdrAppointmentTypeMappingRow,
  PayerChannelKey,
  PatchCdrAppointmentTypeMappingRequest,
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
    payerChannel: type.payerChannel as PayerChannelKey | null,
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
    patch: PatchCdrAppointmentTypeMappingRequest,
  ): Promise<CdrAppointmentTypeMappingRow | null> {
    const repo = this.dataSource.getRepository(CdrAppointmentType)
    const existing = await repo.findOne({
      where: { orgId, slug: typeSlug, deactivatedAt: IsNull() },
    })
    if (existing == null) {
      return null
    }
    if (patch.quiverAppointmentTypeKey !== undefined) {
      existing.quiverAppointmentTypeKey = patch.quiverAppointmentTypeKey
    }
    if (patch.payerChannel !== undefined) {
      existing.payerChannel = patch.payerChannel
    }
    const saved = await repo.save(existing)
    return rowToResponse(saved)
  }
}

export function createCdrAppointmentTypeMappingService(
  dataSource: DataSource,
): CdrAppointmentTypeMappingService {
  return new CdrAppointmentTypeMappingService(dataSource)
}
