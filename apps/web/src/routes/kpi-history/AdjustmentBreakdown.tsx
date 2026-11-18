import type { KpiHistoryResponse } from '@quiver/types'

type Adjustments = NonNullable<KpiHistoryResponse['adjustments']>
type Cell = NonNullable<Adjustments['revenue']>[number]

const BLOCKS: { title: string; key: 'revenue' | 'atp' | 'privateAtp' | 'tpaFit' | 'tpaAddl' }[] = [
  { title: 'Revenue (also used by revenue per hour)', key: 'revenue' },
  { title: 'ATP', key: 'atp' },
  { title: 'Private ATP', key: 'privateAtp' },
  { title: 'TPA fitting fee', key: 'tpaFit' },
  { title: 'TPA add-on', key: 'tpaAddl' },
]

const ROWS = [
  ['price_concession', 'Price concession'],
  ['write_off', 'Write-off'],
  ['negotiated_rate', 'Negotiated rate'],
  ['other', 'Other'],
] as const

function cellText(cell: Cell, bucket: (typeof ROWS)[number][0]): string {
  if ('nullReason' in cell) return '—'
  return String(cell[bucket])
}

export function AdjustmentBreakdown({
  months,
  adjustments,
}: {
  months: readonly string[]
  adjustments: Adjustments
}) {
  const otherTypeCount = adjustments.otherTypeCount
  return (
    <section aria-label="Adjustments breakdown" className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">Adjustments breakdown</h2>
      {otherTypeCount == null ? null : (
        <p>
          {otherTypeCount} unmapped {otherTypeCount === 1 ? 'type is' : 'types are'} Other. A blank
          cell is waiting on the history refresh. Net revenue, ATP, and fees stay visible.
        </p>
      )}
      {BLOCKS.map((block) => {
        const series = adjustments[block.key]
        if (series == null) return null
        return (
          <div key={block.key}>
            <h3 className="font-medium">{block.title}</h3>
            <table aria-label={block.title}>
              <thead>
                <tr>
                  <th>Bucket</th>
                  {months.map((month) => (
                    <th key={month}>{month}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map(([bucket, label]) => (
                  <tr key={bucket}>
                    <th>{label}</th>
                    {series.map((cell, index) => (
                      <td key={months[index] ?? index}>{cellText(cell, bucket)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
    </section>
  )
}
