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

  async findActiveForOrg(orgId: number, typeSlug: string): Promise<CdrAppointmentType | null> {
    return this.dataSource.getRepository(CdrAppointmentType).findOne({
      where: { orgId, slug: typeSlug, deactivatedAt: IsNull() },
    })
  }

  async applyMapping(
    existing: CdrAppointmentType,
    patch: PatchCdrAppointmentTypeMappingRequest,
  ): Promise<CdrAppointmentTypeMappingRow> {
    if (patch.quiverAppointmentTypeKey !== undefined) {
      existing.quiverAppointmentTypeKey = patch.quiverAppointmentTypeKey
    }
    if (patch.payerChannel !== undefined) {
      existing.payerChannel = patch.payerChannel
    }
    const saved = await this.dataSource.getRepository(CdrAppointmentType).save(existing)
    return rowToResponse(saved)
  }
}

export function createCdrAppointmentTypeMappingService(
  dataSource: DataSource,
): CdrAppointmentTypeMappingService {
  return new CdrAppointmentTypeMappingService(dataSource)
}
