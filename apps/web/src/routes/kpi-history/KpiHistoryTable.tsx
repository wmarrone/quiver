import { DEFINITIONS, kpiAlignmentNotice, kpiHistoryGroup } from '@quiver/definitions'
import type {
  KpiCell,
  KpiHistoryResponse,
  KpiHistoryScopeOption,
  KpiNullReason,
} from '@quiver/types'
import { activeDatabaseNote, asOfLabel, formatKpiValue, formatYoy, yoyTone } from './formatKpi'
import {
  ByKpiBreakdown,
  GroupingReference,
  type ByKpiRow,
  type KpiHistoryRow,
} from './KpiHistoryViews'

type KpiYoy = KpiHistoryResponse['scope']['yoy'][string]

const KPI_BLANK_COPY: Record<KpiNullReason, string> = {
  mixed_versions_pending_recompute:
    'Blank: practices in this total are on different calculation versions. It fills in after the next nightly update.',
  live_queue_closed_month:
    'Blank: this number is a live queue and is only shown for the current month.',
  no_data: 'Blank: there is no activity to report for this month.',
}

export type { ByKpiRow, KpiHistoryRow }

export type KpiHistoryTableProps = {
  scopes: readonly KpiHistoryScopeOption[]
  months: readonly string[]
  rows: readonly KpiHistoryRow[]
  onScope: (slug: string) => void
  selectedScope: string
  yoy?: Record<string, KpiYoy>
  notes?: Record<string, 'sum_of_locations' | 'sum_of_practices'>
  includedPracticeCount?: number
  view?: 'table' | 'byKpi' | 'grouping'
  openMonth?: string | null
  currentMonthComputedAt?: string | null
  kpiId?: string
  byKpiRows?: readonly ByKpiRow[]
  visibleKpiIds?: ReadonlySet<string>
}

function scopeValue(option: KpiHistoryScopeOption): string {
  return `${option.kind}:${option.slug ?? ''}`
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

/** Month columns for one scope. Operating units are whatever the scope list already contains. */
export function KpiHistoryTable({
  scopes,
  months,
  rows,
  onScope,
  selectedScope,
  yoy,
  notes,
  includedPracticeCount,
  view = 'table',
  openMonth,
  currentMonthComputedAt,
  kpiId,
  byKpiRows,
  visibleKpiIds,
}: KpiHistoryTableProps) {
  const showYoy = months.length >= 13
  const databaseNote = activeDatabaseNote(notes?.['vcp.active-database'])
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-1 text-sm">
        Scope
        <select
          aria-label="KPI history scope"
          value={selectedScope}
          onChange={(event) => onScope(event.target.value)}
        >
          {scopes.map((option) => (
            <option key={scopeValue(option)} value={scopeValue(option)}>
              {option.label}
              {option.inactive ? ' (inactive)' : ''}
            </option>
          ))}
        </select>
      </label>
      {includedPracticeCount == null ? null : (
        <p>Total of {includedPracticeCount} practices you can access</p>
      )}
      {view === 'grouping' ? (
        <GroupingReference ids={visibleKpiIds} />
      ) : view === 'byKpi' ? (
        (byKpiRows ?? []).length === 0 ? (
          <p>No KPI history for this scope.</p>
        ) : (
          <ByKpiBreakdown
            kpiId={kpiId ?? ''}
            months={months}
            rows={byKpiRows ?? []}
            showYoy={showYoy}
            openMonth={openMonth}
            asOf={currentMonthComputedAt}
            databaseNote={databaseNote}
            cellText={cellText}
            yoyText={yoyText}
          />
        )
      ) : rows.length === 0 ? (
        <p>No KPI history for this scope.</p>
      ) : (
        <table aria-label="KPI history">
          <thead>
            <tr>
              <th>KPI</th>
              {months.map((month) => (
                <th key={month}>
                  {month}
                  {month === openMonth && currentMonthComputedAt != null ? (
                    <span className="block text-xs">as of {asOfLabel(currentMonthComputedAt)}</span>
                  ) : null}
                </th>
              ))}
              {showYoy ? <th>Year over year</th> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <HistoryRow
                key={row.id}
                row={row}
                months={months}
                showYoy={showYoy}
                yoy={yoy?.[row.id]}
                databaseNote={row.id === 'vcp.active-database' ? databaseNote : null}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function HistoryRow({
  row,
  months,
  showYoy,
  yoy,
  databaseNote,
}: {
  row: KpiHistoryRow
  months: readonly string[]
  showYoy: boolean
  yoy: KpiYoy | undefined
  databaseNote: string | null
}) {
  const definition = DEFINITIONS.find((entry) => entry.id === row.id)
  const notice = kpiAlignmentNotice(row.id)
  const lower = kpiHistoryGroup(row.id)?.lowerIsBetter === true
  const shownYoy = yoyText(yoy)
  return (
    <tr>
      <th scope="row" title={definition?.plainLanguage}>
        {row.label}
        {definition?.reviewStatus === 'provisional-pending-sme' ? (
          <span className="ml-2 text-xs">Provisional</span>
        ) : null}
        {row.id === 'vcp.new-patient-channel-series' ? (
          <span className="sr-only"> Private plus TPA. See the private and TPA rows.</span>
        ) : null}
        {notice == null ? null : <span className="ml-2 text-xs">{notice}</span>}
        {databaseNote == null ? null : <span className="sr-only">{databaseNote}</span>}
        {lower ? <span className="sr-only">Lower is better</span> : null}
      </th>
      {row.cells.map((item, index) => {
        const shown = cellText(row.id, item)
        return (
          <td key={months[index] ?? index}>
            {shown.text}
            {shown.note == null ? null : <span className="sr-only">{shown.note}</span>}
          </td>
        )
      })}
      {showYoy ? (
        <td className={yoyTone(row.id, yoy?.value)}>
          {shownYoy.text}
          {shownYoy.note == null ? null : <span className="sr-only">{shownYoy.note}</span>}
        </td>
      ) : null}
    </tr>
  )
}
