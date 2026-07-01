import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'

const pipelineStages = [
  {
    name: 'Outreach',
    count: 9,
    bar: 'bg-night-mist-border',
    surface: 'bg-night-mist/50',
    badge: 'secondary' as const,
  },
  {
    name: 'LOI sent',
    count: 5,
    bar: 'bg-night',
    surface: 'bg-night-mist/70',
    badge: 'secondary' as const,
  },
  {
    name: 'Diligence',
    count: 7,
    bar: 'bg-gold',
    surface: 'bg-gold-tint/50',
    badge: 'default' as const,
  },
  {
    name: 'Closing',
    count: 3,
    bar: 'bg-forest',
    surface: 'bg-forest-tint/70',
    badge: 'success' as const,
  },
  {
    name: 'Stalled',
    count: 3,
    bar: 'bg-destructive',
    surface: 'bg-destructive/10',
    badge: 'destructive' as const,
  },
]

function PipelineStageRow({ name, count, bar, surface, badge }: (typeof pipelineStages)[number]) {
  return (
    <div
      className={cn(
        'relative flex items-center gap-2.5 py-2.5 pl-4 pr-3',
        'border-border/60 border-y border-r',
        'first:border-t',
        surface,
      )}
      style={{
        clipPath: 'polygon(10px 0, 100% 0, 100% 100%, 0 100%, 0 10px)',
      }}
    >
      <span
        className={cn('absolute bottom-0 left-0 top-0 w-1', bar)}
        style={{ clipPath: 'polygon(0 10px, 10px 0, 100% 0, 100% 100%, 0 100%)' }}
        aria-hidden
      />
      <span className="flex-1 text-sm">{name}</span>
      <Badge variant={badge}>{count}</Badge>
    </div>
  )
}

export function PipelinePanel() {
  return (
    <Card>
      <CardHeader className="flex-row items-baseline justify-between space-y-0 pb-2">
        <CardTitle className="text-h3">Pipeline</CardTitle>
        <span className="text-gold text-xs font-medium">27 total →</span>
      </CardHeader>
      <CardContent className="flex flex-col gap-0 p-0 pt-1">
        {pipelineStages.map((stage) => (
          <PipelineStageRow key={stage.name} {...stage} />
        ))}
      </CardContent>
    </Card>
  )
}
