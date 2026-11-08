import { DEFINITIONS, KPI_HISTORY_GROUPS, kpiAlignmentNotice } from '@quiver/definitions'
import type { KpiCell, KpiHistoryResponse } from '@quiver/types'
import { asOfLabel, yoyTone } from './formatKpi'

export type KpiHistoryRow = {
  id: string
  label: string
  cells: readonly KpiCell[]
}

type KpiYoy = KpiHistoryResponse['scope']['yoy'][string]

export function KpiHeading({ kpiId }: { kpiId: string }) {
  const definition = DEFINITIONS.find((entry) => entry.id === kpiId)
  const notice = kpiAlignmentNotice(kpiId)
  return (
    <h2 title={definition?.plainLanguage}>
      {definition?.label ?? kpiId}
      {definition?.reviewStatus === 'provisional-pending-sme' ? (
        <span className="ml-2 text-xs">Provisional</span>
      ) : null}
      {notice == null ? null : <span className="ml-2 text-xs">{notice}</span>}
    </h2>
  )
}

export function GroupingReference({ ids }: { ids?: ReadonlySet<string> }) {
  const groups =
    ids == null ? KPI_HISTORY_GROUPS : KPI_HISTORY_GROUPS.filter((group) => ids.has(group.id))
  return (
    <table aria-label="KPI grouping reference">
      <thead>
        <tr>
          <th>KPI</th>
          <th>Id</th>
          <th>Unit</th>
          <th>Domain</th>
          <th>Class</th>
          <th>Direction</th>
          <th>Pooling</th>
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => {
          const definition = DEFINITIONS.find((entry) => entry.id === group.id)
          const notice = kpiAlignmentNotice(group.id)
          return (
            <tr key={group.id}>
              <th scope="row" title={definition?.plainLanguage}>
                {definition?.label ?? group.id}
                {definition?.reviewStatus === 'provisional-pending-sme' ? (
                  <span className="ml-2 text-xs">Provisional</span>
                ) : null}
                {notice == null ? null : <span className="ml-2 text-xs">{notice}</span>}
              </th>
              <td>{group.id}</td>
              <td>{definition?.unit ?? ''}</td>
              <td>{group.domain}</td>
              <td>{group.kpiClass === 'leading' ? 'Leading' : 'Lagging'}</td>
              <td>{group.lowerIsBetter ? 'Lower is better' : 'Higher is better'}</td>
              <td>{group.poolingRule.notes}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export type ByKpiRow = KpiHistoryRow & { yoy?: KpiYoy }

export function ByKpiBreakdown({
  kpiId,
  months,
  rows,
  showYoy,
  openMonth,
  asOf,
  databaseNote,
  cellText,
  yoyText,
}: {
  kpiId: string
  months: readonly string[]
  rows: readonly ByKpiRow[]
  showYoy: boolean
  openMonth?: string | null
  asOf?: string | null
  databaseNote: string | null
  cellText: (
    id: string,
    cell: ByKpiRow['cells'][number] | undefined,
  ) => {
    text: string
    note: string | null
  }
  yoyText: (change: KpiYoy | undefined) => { text: string; note: string | null }
}) {
  return (
    <div aria-label="KPI history by KPI">
      <KpiHeading kpiId={kpiId} />
      {kpiId === 'vcp.active-database' && databaseNote != null ? <p>{databaseNote}</p> : null}
      <table>
        <thead>
          <tr>
            <th>Scope</th>
            {months.map((month) => (
              <th key={month}>
                {month}
                {month === openMonth && asOf != null ? (
                  <span className="block text-xs">as of {asOfLabel(asOf)}</span>
                ) : null}
              </th>
            ))}
            {showYoy ? <th>Year over year</th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const shownYoy = yoyText(row.yoy)
            return (
              <tr key={row.id}>
                <th scope="row">{row.label}</th>
                {row.cells.map((item, index) => {
                  const shown = cellText(kpiId, item)
                  return (
                    <td key={months[index] ?? index}>
                      {shown.text}
                      {shown.note == null ? null : <span className="sr-only">{shown.note}</span>}
                    </td>
                  )
                })}
                {showYoy ? (
                  <td className={yoyTone(kpiId, row.yoy?.value)}>
                    {shownYoy.text}
                    {shownYoy.note == null ? null : (
                      <span className="sr-only">{shownYoy.note}</span>
                    )}
                  </td>
                ) : null}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
