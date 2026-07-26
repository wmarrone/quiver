import { FeeMappingAdmin } from '@/components/fee-mappings/FeeMappingAdmin'

export default function FeeMappingsRoute() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">TPA fee mappings</h1>
        <p className="text-muted-foreground text-sm">
          Map FEE line-item descriptions to TPA economic roles for VCP Planner actuals.
        </p>
      </div>
      <FeeMappingAdmin />
    </div>
  )
}
