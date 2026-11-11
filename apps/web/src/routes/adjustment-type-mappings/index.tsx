import { AdjustmentTypeMappingAdmin } from '@/components/adjustment-type-mappings/AdjustmentTypeMappingAdmin'

export default function AdjustmentTypeMappingsRoute() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Adjustment types</h1>
        <p className="text-muted-foreground text-sm">
          Map each adjustment type to a price concession, a write-off, or a negotiated rate.
          Unmapped types stay in Other. Nothing is filled in for you.
        </p>
      </div>
      <AdjustmentTypeMappingAdmin />
    </div>
  )
}
