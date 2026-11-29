import {
  useCdrAdjustmentTypeMappingsQuery,
  useDeleteCdrAdjustmentTypeMappingMutation,
  usePutCdrAdjustmentTypeMappingMutation,
} from '@/hooks/useCdrAdjustmentTypeMappings'
import { AdjustmentTypeMappingTable } from '@/components/adjustment-type-mappings/AdjustmentTypeMappingTable'
import { MappingImpactPanel } from '@/components/cdr/MappingImpactPanel'
import type { AdjustmentTypeRole } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { toast } from 'sonner'

export function AdjustmentTypeMappingAdmin() {
  const query = useCdrAdjustmentTypeMappingsQuery()
  const put = usePutCdrAdjustmentTypeMappingMutation()
  const remove = useDeleteCdrAdjustmentTypeMappingMutation()
  const pending = put.isPending || remove.isPending

  if (query.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (query.isError || query.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Adjustment types could not be loaded.
      </p>
    )
  }

  const data = query.data
  const recalculating = data.currentRevision !== data.recomputedRevision

  function saveRole(adjustmentType: string, role: AdjustmentTypeRole) {
    put.mutate(
      { adjustmentType, role },
      {
        onSuccess: () => toast.success(`Updated role for ${adjustmentType}`),
        onError: () => toast.error(`Failed to update role for ${adjustmentType}`),
      },
    )
  }

  function clearRole(slug: string, adjustmentType: string) {
    remove.mutate(slug, {
      onSuccess: () => toast.success(`Cleared role for ${adjustmentType}`),
      onError: () => toast.error(`Failed to clear role for ${adjustmentType}`),
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Adjustment types</CardTitle>
        <CardDescription>
          Map each adjustment type to a price concession, a write-off, or a negotiated rate.
          Unmapped and typeless adjustments stay in Other. Nothing is filled in for you.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MappingImpactPanel kind="adjustment_type" />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {data.otherTypeCount} {data.otherTypeCount === 1 ? 'type is' : 'types are'} Other
          </Badge>
          <Badge variant="outline">
            {data.mappedCount} of {data.totalCount} mapped
          </Badge>
          {recalculating ? <Badge variant="outline">Recalculating history…</Badge> : null}
        </div>
        {data.rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No adjustment types are in the netting population.
          </p>
        ) : (
          <AdjustmentTypeMappingTable
            rows={data.rows}
            pending={pending}
            onRole={saveRole}
            onClear={(slug) => {
              const row = data.rows.find((item) => item.slug === slug)
              clearRole(slug, row?.adjustmentType ?? 'adjustment type')
            }}
          />
        )}
      </CardContent>
    </Card>
  )
}
