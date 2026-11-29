import type { DataSource, EntityManager } from 'typeorm'
import {
  PRODUCT_TYPE_BY_KEY,
  type CdrFeeMappingListResponse,
  type CdrFeeMappingRow,
  type PutCdrFeeMappingRequest,
  type TpaFeeRoleKey,
} from '@quiver/types'
import { CdrFeeMapping } from '../../entities/CdrFeeMapping'
import { CdrLineItem } from '../../entities/CdrLineItem'

const FEE_TYPE_CODE = PRODUCT_TYPE_BY_KEY.get('fee')!.code

type FeeDescriptionAggRow = {
  description: string
  lineCount: string | number
  totalAmountCents: string | number
  avgAmountCents: string | number
  feeRole: string | null
}

function parseIntOrZero(value: string | number | null | undefined): number {
  if (value == null) return 0
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  return Number.isFinite(n) ? n : 0
}

function rowToResponse(row: FeeDescriptionAggRow): CdrFeeMappingRow {
  return {
    description: row.description,
    feeRole: (row.feeRole as TpaFeeRoleKey | null) ?? null,
    lineCount: parseIntOrZero(row.lineCount),
    totalAmountCents: parseIntOrZero(row.totalAmountCents),
    avgAmountCents: parseIntOrZero(row.avgAmountCents),
  }
}

export class CdrFeeMappingService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Distinct FEE descriptions for the org (derived from line items), left-joined
   * to any human-assigned fee role mapping.
   */
  async listForOrg(orgId: number): Promise<CdrFeeMappingListResponse> {
    const rows = await this.dataSource
      .getRepository(CdrLineItem)
      .createQueryBuilder('li')
      .leftJoin(CdrFeeMapping, 'fm', 'fm.org_id = li.org_id AND fm.description = li.description')
      .select('li.description', 'description')
      .addSelect('COUNT(*)', 'lineCount')
      .addSelect('COALESCE(SUM(CAST(li.total_amount_cents AS SIGNED)), 0)', 'totalAmountCents')
      .addSelect('COALESCE(ROUND(AVG(CAST(li.total_amount_cents AS SIGNED))), 0)', 'avgAmountCents')
      .addSelect('fm.fee_role', 'feeRole')
      .where('li.org_id = :orgId', { orgId })
      .andWhere('li.deactivated_at IS NULL')
      .andWhere('li.type_code = :feeType', { feeType: FEE_TYPE_CODE })
      .andWhere('li.description IS NOT NULL')
      .andWhere("li.description <> ''")
      .groupBy('li.description')
      .addGroupBy('fm.fee_role')
      .orderBy('li.description', 'ASC')
      .getRawMany<FeeDescriptionAggRow>()

    const mapped = rows.map(rowToResponse)
    return {
      rows: mapped,
      mappedCount: mapped.filter((r) => r.feeRole != null).length,
      totalCount: mapped.length,
    }
  }

  /**
   * Upsert a fee-role mapping inside a caller-owned transaction and return its
   * before/after state + row id for atomic audit + precompute enqueue.
   */
  async upsertMappingTx(
    em: EntityManager,
    orgId: number,
    body: PutCdrFeeMappingRequest,
  ): Promise<null | {
    id: number
    description: string
    oldFeeRole: TpaFeeRoleKey | null
    newFeeRole: TpaFeeRoleKey | null
    unchanged: boolean
  }> {
    const description = body.description.trim()
    if (description.length === 0) {
      return null
    }
    const repo = em.getRepository(CdrFeeMapping)
    const existing = await repo.findOne({ where: { orgId, description } })
    const oldFeeRole = (existing?.feeRole as TpaFeeRoleKey | null) ?? null
    const newFeeRole = (body.feeRole as TpaFeeRoleKey | null) ?? null
    if (oldFeeRole === newFeeRole) {
      return {
        id: existing != null ? Number(existing.id) : 0,
        description,
        oldFeeRole,
        newFeeRole,
        unchanged: true,
      }
    }

    let writtenId = existing != null ? Number(existing.id) : 0
    if (newFeeRole == null) {
      if (existing != null) {
        writtenId = Number(existing.id)
        await repo.remove(existing)
      }
    } else if (existing != null) {
      existing.feeRole = newFeeRole
      const saved = await repo.save(existing)
      writtenId = Number(saved.id)
    } else {
      const created = repo.create({
        orgId,
        description,
        feeRole: newFeeRole,
      })
      const saved = await repo.save(created)
      writtenId = Number(saved.id)
    }
    return {
      id: writtenId,
      description,
      oldFeeRole,
      newFeeRole,
      unchanged: false,
    }
  }

  /**
   * Upsert a fee-role mapping for a description, or delete when feeRole is null.
   * Returns the updated list row for that description (aggregates from line items).
   */
  async upsertMapping(
    orgId: number,
    body: PutCdrFeeMappingRequest,
  ): Promise<CdrFeeMappingRow | null> {
    const res = await this.dataSource.transaction((em) => this.upsertMappingTx(em, orgId, body))
    if (res == null) {
      return null
    }
    return this.getRowForDescription(orgId, res.description)
  }

  async getRowForDescription(orgId: number, description: string): Promise<CdrFeeMappingRow> {
    const row = await this.dataSource
      .getRepository(CdrLineItem)
      .createQueryBuilder('li')
      .leftJoin(CdrFeeMapping, 'fm', 'fm.org_id = li.org_id AND fm.description = li.description')
      .select('li.description', 'description')
      .addSelect('COUNT(*)', 'lineCount')
      .addSelect('COALESCE(SUM(CAST(li.total_amount_cents AS SIGNED)), 0)', 'totalAmountCents')
      .addSelect('COALESCE(ROUND(AVG(CAST(li.total_amount_cents AS SIGNED))), 0)', 'avgAmountCents')
      .addSelect('fm.fee_role', 'feeRole')
      .where('li.org_id = :orgId', { orgId })
      .andWhere('li.deactivated_at IS NULL')
      .andWhere('li.type_code = :feeType', { feeType: FEE_TYPE_CODE })
      .andWhere('li.description = :description', { description })
      .groupBy('li.description')
      .addGroupBy('fm.fee_role')
      .getRawOne<FeeDescriptionAggRow>()

    if (row != null) {
      return rowToResponse(row)
    }

    const mapping = await this.dataSource.getRepository(CdrFeeMapping).findOne({
      where: { orgId, description },
    })
    return {
      description,
      feeRole: (mapping?.feeRole as TpaFeeRoleKey | null) ?? null,
      lineCount: 0,
      totalAmountCents: 0,
      avgAmountCents: 0,
    }
  }
}

export function createCdrFeeMappingService(dataSource: DataSource): CdrFeeMappingService {
  return new CdrFeeMappingService(dataSource)
}
