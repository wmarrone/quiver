import { Badge } from '@quiver/core-ui/components/ui/badge'
import { DemoRow, SubTitle } from './ButtonsSection'

export function BadgesSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoRow label="Variants">
        <Badge>Default</Badge>
        <Badge variant="secondary">Secondary</Badge>
        <Badge variant="outline">Outline</Badge>
        <Badge variant="destructive">Destructive</Badge>
      </DemoRow>

      <DemoRow label="With Quiver Palette (status)">
        <Badge className="border-green-600/30 bg-green-500/10 text-green-700 dark:text-green-400">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Active
        </Badge>
        <Badge className="border-yellow-500/30 bg-yellow-400/10 text-yellow-700 dark:text-yellow-300">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Pending
        </Badge>
        <Badge className="border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-400">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Error
        </Badge>
        <Badge className="border-blue-600/30 bg-blue-500/10 text-blue-700 dark:text-blue-400">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Info
        </Badge>
      </DemoRow>

      <div className="flex flex-col gap-2">
        <SubTitle>Counts / counters</SubTitle>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            Inbox <Badge variant="secondary">12</Badge>
          </div>
          <div className="flex items-center gap-1.5 text-sm font-medium">
            Alerts <Badge variant="destructive">3</Badge>
          </div>
        </div>
      </div>
    </div>
  )
}
