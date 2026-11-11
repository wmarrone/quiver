import { EmptyState } from '@/components/common/EmptyState'
import type { KpiCell, KpiHistoryResponse, KpiNullReason } from '@quiver/types'
import { activeDatabaseNote, formatKpiValue, formatYoy } from './formatKpi'
import { useState } from 'react'
import { ByKpiBreakdown, type ByKpiRow, type RowExpansion } from './KpiHistoryViews'

type KpiYoy = KpiHistoryResponse['scope']['yoy'][string]

const KPI_BLANK_COPY: Record<KpiNullReason, string> = {
  mixed_versions_pending_recompute:
    'Blank: practices in this total are on different calculation versions. It fills in after the next nightly update.',
  live_queue_closed_month:
    'Blank: this number is a live queue and is only shown for the current month.',
  no_data: 'Blank: there is no activity to report for this month.',
  concession_mapping_recompute_pending:
    'Blank: this breakdown is recalculating after an adjustment-type change.',
}

export type KpiHistorySection = {
  kpiId: string
  rows: readonly ByKpiRow[]
}

export type KpiHistoryTableProps = {
  months: readonly string[]
  sections: readonly KpiHistorySection[]
  notes?: Record<string, 'sum_of_locations' | 'sum_of_practices'>
  includedPracticeCount?: number
  openMonth?: string | null
  currentMonthComputedAt?: string | null
  emptyTitle?: string
}

function cellText(id: string, cell: KpiCell | undefined): { text: string; note: string | null } {
  if (cell == null || cell.value == null) {
    const reason = cell?.value === null ? cell.nullReason : 'no_data'
    return { text: '—', note: KPI_BLANK_COPY[reason] }
  }
  return { text: formatKpiValue(id, cell.value), note: null }
}

function yoyText(change: KpiYoy | undefined): { text: string; note: string | null } {
  if (change == null || change.value == null) {
    const reason = change != null && change.value === null ? change.nullReason : 'no_data'
    return { text: '—', note: KPI_BLANK_COPY[reason] }
  }
  return { text: formatYoy(change.kind, change.value), note: null }
}

/** One heading and scope table for each KPI that matches the page filters. */
export function KpiHistoryTable({
  months,
  sections,
  notes,
  includedPracticeCount,
  openMonth,
  currentMonthComputedAt,
  emptyTitle = 'No KPI history for this scope.',
}: KpiHistoryTableProps) {
  const showYoy = months.length >= 13
  const databaseNote = activeDatabaseNote(notes?.['vcp.active-database'])
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const expansion: RowExpansion = {
    overrides,
    onToggle: (id, expanded) => setOverrides((current) => ({ ...current, [id]: expanded })),
  }
  return (
    <div className="flex flex-col gap-6">
      {includedPracticeCount == null ? null : (
        <p>Total of {includedPracticeCount} practices you can access</p>
      )}
      {sections.length === 0 ? (
        <EmptyState title={emptyTitle} />
      ) : (
        sections.map((section) => (
          <ByKpiBreakdown
            key={section.kpiId}
            kpiId={section.kpiId}
            months={months}
            rows={section.rows}
            expansion={expansion}
            showYoy={showYoy}
            openMonth={openMonth}
            asOf={currentMonthComputedAt}
            databaseNote={databaseNote}
            cellText={cellText}
            yoyText={yoyText}
          />
        ))
      )}
    </div>
  )
}
