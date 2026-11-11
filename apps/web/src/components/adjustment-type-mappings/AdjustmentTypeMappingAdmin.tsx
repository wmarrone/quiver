import {
  useCdrAdjustmentTypeMappingsQuery,
  useDeleteCdrAdjustmentTypeMappingMutation,
  usePutCdrAdjustmentTypeMappingMutation,
} from '@/hooks/useCdrAdjustmentTypeMappings'
import type { AdjustmentTypeRole } from '@quiver/types'
import { AdjustmentTypeMappingTable } from './AdjustmentTypeMappingTable'

export function AdjustmentTypeMappingAdmin() {
  const query = useCdrAdjustmentTypeMappingsQuery()
  const put = usePutCdrAdjustmentTypeMappingMutation()
  const remove = useDeleteCdrAdjustmentTypeMappingMutation()
  const pending = put.isPending || remove.isPending

  if (query.isPending) return <p>Loading adjustment types…</p>
  if (query.isError) return <p>Adjustment types could not be loaded.</p>

  const data = query.data
  if (data == null || data.rows.length === 0) {
    return <p>No adjustment types are in the netting population.</p>
  }
  const recalculating = data.currentRevision !== data.recomputedRevision

  return (
    <div className="flex flex-col gap-3">
      <p>
        {data.otherTypeCount} {data.otherTypeCount === 1 ? 'type is' : 'types are'} Other. Unmapped
        and typeless adjustments stay in Other until someone maps them.
      </p>
      {recalculating ? <p>Recalculating history…</p> : null}
      <AdjustmentTypeMappingTable
        rows={data.rows}
        pending={pending}
        onRole={(adjustmentType: string, role: AdjustmentTypeRole) => {
          put.mutate({ adjustmentType, role })
        }}
        onClear={(slug) => {
          remove.mutate(slug)
        }}
      />
    </div>
  )
}
