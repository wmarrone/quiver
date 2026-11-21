import { adjustmentRoleJoinSql, nettedAdjustmentSql } from '@quiver/definitions'
import {
  truncateForDisplay,
  type AdjustmentTypeRole,
  type CdrAdjustmentTypeMappingListResponse,
  type CdrAdjustmentTypeMappingRow,
} from '@quiver/types'
import type { DataSource, EntityManager } from 'typeorm'
import { CdrAdjustmentTypeMapping } from '../../entities/CdrAdjustmentTypeMapping'
import { CdrConcessionMappingRevision } from '../../entities/CdrConcessionMappingRevision'

const TYPE_EXPR = `IF(adj.adjustment_type IS NULL OR CHAR_LENGTH(TRIM(adj.adjustment_type)) = 0, '', adj.adjustment_type)`

const POPULATION_FROM = `
  FROM cdr_adjustment adj
  INNER JOIN cdr_invoice invoice
    ON invoice.id = adj.invoice_id AND invoice.org_id = adj.org_id
  ${adjustmentRoleJoinSql('adj', 'map')}
  WHERE adj.org_id = ? AND ${nettedAdjustmentSql('adj', 'invoice')}
`

type AggRow = {
  adjustmentType: string | null
  rowCount: string | number
  totalAmountCents: string | number
  lastSeenMonth: string | null
  role: string | null
  slug: string | null
}

type ExampleRow = {
  adjustmentType: string | null
  description: string | null
}

export type MappingWriteResult = {
  id: number
  adjustmentType: string
  oldRole: AdjustmentTypeRole | null
  newRole: AdjustmentTypeRole | null
  created: boolean
}

function asNumber(value: string | number | null | undefined): number {
  if (value == null) return 0
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

function isStoredRole(value: string | null): value is AdjustmentTypeRole {
  return value === 'price_concession' || value === 'write_off' || value === 'negotiated_rate'
}

export class CdrAdjustmentTypeMappingService {
  constructor(private readonly dataSource: DataSource) {}

  async listForOrg(
    orgId: number,
    options: { includeExamples: boolean },
  ): Promise<CdrAdjustmentTypeMappingListResponse> {
    const rows = (await this.dataSource.query(
      `
      SELECT ${TYPE_EXPR} AS adjustmentType,
             COUNT(*) AS rowCount,
             COALESCE(SUM(adj.amount_cents), 0) AS totalAmountCents,
             DATE_FORMAT(MAX(adj.adjusted_at), '%Y-%m') AS lastSeenMonth,
             MAX(map.role) AS role,
             MAX(map.slug) AS slug
      ${POPULATION_FROM}
      GROUP BY ${TYPE_EXPR}
      ORDER BY adjustmentType
      `,
      [orgId],
    )) as AggRow[]

    const examples = options.includeExamples ? await this.exampleByType(orgId) : null
    const revision = await this.readRevision(orgId)
    return toList(rows, examples, revision)
  }

  async findForOrg(orgId: number, slug: string): Promise<CdrAdjustmentTypeMapping | null> {
    return this.dataSource.getRepository(CdrAdjustmentTypeMapping).findOne({
      where: { orgId, slug },
    })
  }

  /**
   * Store the population's grouped spelling. Returns `outside` when the type
   * is not in the live netting population, including a blank type.
   */
  async upsert(
    em: EntityManager,
    orgId: number,
    body: { adjustmentType: string; role: AdjustmentTypeRole },
  ): Promise<MappingWriteResult | 'outside' | 'unchanged'> {
    const matched = (await em.query(
      `SELECT ${TYPE_EXPR} AS adjustmentType ${POPULATION_FROM} AND adj.adjustment_type = ? LIMIT 1`,
      [orgId, body.adjustmentType],
    )) as Array<{ adjustmentType: string | null }>
    const grouped = matched[0]?.adjustmentType
    if (grouped == null || grouped.length === 0) return 'outside'

    const repo = em.getRepository(CdrAdjustmentTypeMapping)
    const existing = await repo
      .createQueryBuilder('mapping')
      .where('mapping.org_id = :orgId', { orgId })
      .andWhere('mapping.adjustment_type = :adjustmentType', { adjustmentType: grouped })
      .getOne()
    if (existing != null) {
      if (existing.role === body.role) return 'unchanged'
      const oldRole = isStoredRole(existing.role) ? existing.role : null
      existing.adjustmentType = grouped
      existing.role = body.role
      const saved = await repo.save(existing)
      return {
        id: asNumber(saved.id),
        adjustmentType: grouped,
        oldRole,
        newRole: body.role,
        created: false,
      }
    }
    const created = repo.create({ orgId, adjustmentType: grouped, role: body.role })
    const saved = await repo.save(created)
    return {
      id: asNumber(saved.id),
      adjustmentType: grouped,
      oldRole: null,
      newRole: body.role,
      created: true,
    }
  }

  async remove(em: EntityManager, orgId: number, slug: string): Promise<MappingWriteResult | null> {
    const repo = em.getRepository(CdrAdjustmentTypeMapping)
    const existing = await repo.findOne({ where: { orgId, slug } })
    if (existing == null) return null
    const result: MappingWriteResult = {
      id: asNumber(existing.id),
      adjustmentType: existing.adjustmentType,
      oldRole: isStoredRole(existing.role) ? existing.role : null,
      newRole: null,
      created: false,
    }
    await repo.delete({ id: existing.id })
    return result
  }

  private async exampleByType(orgId: number): Promise<Map<string, string>> {
    const rows = (await this.dataSource.query(
      `
      SELECT adjustmentType, description FROM (
        SELECT ${TYPE_EXPR} AS adjustmentType,
               LEFT(adj.description, 480) AS description,
               ROW_NUMBER() OVER (
                 PARTITION BY ${TYPE_EXPR}
                 ORDER BY adj.adjusted_at DESC, adj.id DESC
               ) AS rn
        ${POPULATION_FROM}
          AND adj.description IS NOT NULL
      ) ranked
      WHERE rn = 1
      `,
      [orgId],
    )) as ExampleRow[]
    const out = new Map<string, string>()
    for (const row of rows) {
      if (row.adjustmentType == null || row.description == null) continue
      const text = truncateForDisplay(row.description, 120)
      if (text.length > 0) out.set(row.adjustmentType, text)
    }
    return out
  }

  private async readRevision(orgId: number): Promise<{ current: number; recomputed: number }> {
    const row = await this.dataSource.getRepository(CdrConcessionMappingRevision).findOne({
      where: { orgId },
    })
    return {
      current: row?.currentRevision ?? 0,
      recomputed: row?.recomputedRevision ?? 0,
    }
  }
}

function toList(
  rows: AggRow[],
  examples: Map<string, string> | null,
  revision: { current: number; recomputed: number },
): CdrAdjustmentTypeMappingListResponse {
  const mapped: CdrAdjustmentTypeMappingRow[] = rows.map((row) => {
    const adjustmentType = row.adjustmentType ?? ''
    const role = isStoredRole(row.role) ? row.role : null
    return {
      adjustmentType,
      role,
      slug: row.slug,
      rowCount: asNumber(row.rowCount),
      totalAmountCents: asNumber(row.totalAmountCents),
      lastSeenMonth: row.lastSeenMonth,
      example: examples == null ? null : (examples.get(adjustmentType) ?? null),
    }
  })
  const named = mapped.filter((row) => row.adjustmentType.length > 0)
  const typeless = mapped.filter((row) => row.adjustmentType.length === 0)
  const unmapped = named.filter((row) => row.role == null)
  const noTypeCount = typeless.reduce((sum, row) => sum + row.rowCount, 0)
  const noTypeAmountCents = typeless.reduce((sum, row) => sum + row.totalAmountCents, 0)
  return {
    rows: mapped,
    mappedCount: named.filter((row) => row.role != null).length,
    totalCount: mapped.length,
    unmappedCount: unmapped.length,
    unmappedAmountCents: unmapped.reduce((sum, row) => sum + row.totalAmountCents, 0),
    noTypeCount,
    noTypeAmountCents,
    otherTypeCount: unmapped.length + (noTypeCount > 0 ? 1 : 0),
    currentRevision: revision.current,
    recomputedRevision: revision.recomputed,
  }
}

export function createCdrAdjustmentTypeMappingService(
  dataSource: DataSource,
): CdrAdjustmentTypeMappingService {
  return new CdrAdjustmentTypeMappingService(dataSource)
}
