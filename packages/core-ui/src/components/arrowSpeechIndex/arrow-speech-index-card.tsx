import type { ArrowSpeechIndexComputeResponse, ArrowSpeechIndexConditionKey } from '@quiver/types'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '../ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { cn } from '../../lib/utils'

const CONDITION_ORDER: ArrowSpeechIndexConditionKey[] = ['unaided', 'aidedToTarget', 'actualAided']

export type ArrowSpeechIndexCardProps = {
  result: ArrowSpeechIndexComputeResponse
  className?: string
}

function ConditionCard({
  result,
  conditionKey,
}: {
  result: ArrowSpeechIndexComputeResponse
  conditionKey: ArrowSpeechIndexConditionKey
}) {
  const [expanded, setExpanded] = useState(false)
  const condition = result.conditions[conditionKey]
  const headline = condition.available ? condition.binaural.percent : null

  return (
    <Card className={cn(!condition.available && 'opacity-80')}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-base font-medium">{condition.label}</CardTitle>
          {condition.available && headline != null ? (
            <span className="text-3xl font-semibold tabular-nums">{headline}%</span>
          ) : (
            <Badge variant="outline">Data needed</Badge>
          )}
        </div>
        {!condition.available && condition.dataNeededReason != null ? (
          <p className="text-muted-foreground text-sm">{condition.dataNeededReason}</p>
        ) : null}
      </CardHeader>
      {condition.available ? (
        <CardContent className="pt-0">
          <Collapsible open={expanded} onOpenChange={setExpanded}>
            <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm">
              {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              Per-ear scores
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 space-y-2">
              {(['left', 'right'] as const).map((ear) => {
                const score = condition.perEar[ear].percent
                const label = ear === 'left' ? 'Left' : 'Right'
                return (
                  <div key={ear} className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium tabular-nums">
                      {score != null ? `${score}%` : '—'}
                    </span>
                  </div>
                )
              })}
            </CollapsibleContent>
          </Collapsible>
        </CardContent>
      ) : null}
    </Card>
  )
}

export function ArrowSpeechIndexCard({ result, className }: ArrowSpeechIndexCardProps) {
  return (
    <div className={cn('grid gap-4 md:grid-cols-3', className)}>
      {CONDITION_ORDER.map((key) => (
        <ConditionCard key={key} result={result} conditionKey={key} />
      ))}
    </div>
  )
}
