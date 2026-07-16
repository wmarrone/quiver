import { ChartAreaInteractive } from './chart-area-interactive'
import { DataTable } from './data-table'
import { SectionCards } from './section-cards'
import { PipelinePanel } from './pipeline-panel'
import data from './data.json'
import { Toaster } from '@quiver/core-ui/components/ui/sonner'

export function DashboardPage() {
  return (
    <div className="@container/main flex flex-1 flex-col gap-2">
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <h1 className="text-h2 text-foreground">Good morning, Mark</h1>
          <p className="text-muted-foreground mt-1 text-sm">Network overview · last 12 months</p>
        </div>
        <SectionCards />
        <div className="grid gap-4 px-4 lg:grid-cols-[2fr_1fr] lg:px-6">
          <ChartAreaInteractive />
          <PipelinePanel />
        </div>
        <DataTable data={data} />
      </div>
      <Toaster />
    </div>
  )
}
