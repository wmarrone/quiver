import type { DataSource } from 'typeorm'
import { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { CdrVisit } from '../../../entities/CdrVisit'
import {
  ROSTER_LOOKBACK_CATCHUP_MS,
  ROSTER_LOOKBACK_NON_CATCHUP_MS,
  TIER1_BEFORE_MS,
  TIER2_BEFORE_MS,
} from './constants'
import type { RosterVisitRow } from './windowCalc'

type RawRosterRow = {
  orgId: number | string
  scheduledAt: Date | string
  scheduledEndAt: Date | string | null
  status: string | null
  deactivatedAt: Date | string | null
  defaultDurationSeconds: number | string | null
}

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value)
}

function toOptionalPositiveInt(value: number | string | null | undefined): number | null {
  if (value == null) return null
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

/**
 * Quiver DB-only roster read for visit-window evaluation (AC-15, AC-17, AC-24, AC-26):
 * - Selects ONLY scheduling timestamps, status, deactivated_at, and default duration (zero PHI columns).
 * - Never selects or filters on `visit_anchor_date` or `visit_anchor_at`.
 * - Never filters on `status` (every patient visit status counts unless `deactivated_at` is set).
 * - Uses bound UTC parameters computed from injected `now` (zero SQL `NOW()`).
 */
export async function loadVisitWindowRoster(
  dataSource: DataSource,
  orgIds: readonly number[],
  now: Date,
  catchUpOpen: boolean,
): Promise<Map<number, RosterVisitRow[]>> {
  const byOrg = new Map<number, RosterVisitRow[]>()
  if (orgIds.length === 0) return byOrg

  const lookbackMs = catchUpOpen ? ROSTER_LOOKBACK_CATCHUP_MS : ROSTER_LOOKBACK_NON_CATCHUP_MS
  const lookaheadMs = catchUpOpen ? TIER1_BEFORE_MS : TIER2_BEFORE_MS
  const windowStart = new Date(now.getTime() - lookbackMs)
  const windowEnd = new Date(now.getTime() + lookaheadMs)

  const rows = await dataSource
    .getRepository(CdrVisit)
    .createQueryBuilder('v')
    .leftJoin(CdrAppointmentType, 'at', 'at.id = v.appointment_type_id')
    .select([
      'v.org_id AS orgId',
      'v.scheduled_at AS scheduledAt',
      'v.scheduled_end_at AS scheduledEndAt',
      'v.status AS status',
      'v.deactivated_at AS deactivatedAt',
      'at.default_duration_seconds AS defaultDurationSeconds',
    ])
    .where('v.org_id IN (:...orgIds)', { orgIds })
    .andWhere('v.deactivated_at IS NULL')
    .andWhere('v.scheduled_at IS NOT NULL')
    .andWhere('v.scheduled_at >= :windowStart', { windowStart })
    .andWhere('v.scheduled_at <= :windowEnd', { windowEnd })
    .getRawMany<RawRosterRow>()

  for (const raw of rows) {
    const orgId = Number(raw.orgId)
    if (!Number.isFinite(orgId)) continue
    const list = byOrg.get(orgId) ?? []
    list.push({
      orgId,
      scheduledAt: toDate(raw.scheduledAt),
      scheduledEndAt: raw.scheduledEndAt != null ? toDate(raw.scheduledEndAt) : null,
      defaultDurationSeconds: toOptionalPositiveInt(raw.defaultDurationSeconds),
    })
    byOrg.set(orgId, list)
  }

  return byOrg
}
