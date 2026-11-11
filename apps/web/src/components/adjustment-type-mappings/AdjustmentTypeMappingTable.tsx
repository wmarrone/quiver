import type { AdjustmentTypeRole, CdrAdjustmentTypeMappingRow } from '@quiver/types'

const ROLES: { key: AdjustmentTypeRole; label: string }[] = [
  { key: 'price_concession', label: 'Price concession' },
  { key: 'write_off', label: 'Write-off' },
  { key: 'negotiated_rate', label: 'Negotiated rate' },
]

export function AdjustmentTypeMappingTable({
  rows,
  pending,
  onRole,
  onClear,
}: {
  rows: readonly CdrAdjustmentTypeMappingRow[]
  pending: boolean
  onRole: (adjustmentType: string, role: AdjustmentTypeRole) => void
  onClear: (slug: string) => void
}) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left">
          <th>Type</th>
          <th>Role</th>
          <th>Rows</th>
          <th>Amount</th>
          <th>Example</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.adjustmentType || '(no type)'}>
            <td>{row.adjustmentType.length > 0 ? row.adjustmentType : 'No type'}</td>
            <td>
              {row.adjustmentType.length === 0 ? (
                'Other'
              ) : (
                <select
                  aria-label={`Role for ${row.adjustmentType}`}
                  value={row.role ?? ''}
                  disabled={pending}
                  onChange={(event) => {
                    const value = event.target.value
                    if (value === '') {
                      if (row.slug != null) onClear(row.slug)
                      return
                    }
                    onRole(row.adjustmentType, value as AdjustmentTypeRole)
                  }}
                >
                  <option value="">Other</option>
                  {ROLES.map((role) => (
                    <option key={role.key} value={role.key}>
                      {role.label}
                    </option>
                  ))}
                </select>
              )}
            </td>
            <td>{row.rowCount}</td>
            <td>{row.totalAmountCents}</td>
            <td>{row.example ?? ''}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
