import { Badge } from '@quiver/core-ui/components/ui/badge'
import { DemoRow, SubTitle } from './ButtonsSection'

export function BadgesSection() {
  return (
    <div className="flex flex-col gap-6">
      <DemoRow label="Brand variants">
        <Badge>Default (Nightfall)</Badge>
        <Badge variant="gold">Gold accent</Badge>
        <Badge variant="secondary">Secondary (Mist)</Badge>
        <Badge variant="outline">Outline</Badge>
        <Badge variant="destructive">Destructive</Badge>
      </DemoRow>

      <DemoRow label="Semantic status">
        <Badge variant="success">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Active
        </Badge>
        <Badge variant="warning">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Pending
        </Badge>
        <Badge variant="destructive">
          <span className="mr-1 inline-block size-1.5 rounded-full bg-current" />
          Error
        </Badge>
        <Badge variant="info">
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
