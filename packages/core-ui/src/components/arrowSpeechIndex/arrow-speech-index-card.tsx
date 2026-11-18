import {
  formatAudgConversionSource,
  type ArrowSpeechIndexAudiogramLevelSources,
  type ArrowSpeechIndexBandSource,
  type ArrowSpeechIndexComputeResponse,
  type ArrowSpeechIndexConditionKey,
  type AudgConversionSource,
} from '@quiver/types'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '../ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible'
import { cn } from '../../lib/utils'

const CONDITION_ORDER: ArrowSpeechIndexConditionKey[] = ['unaided', 'aidedToTarget', 'actualAided']
const DISPLAY_SOURCE_ORDER: readonly AudgConversionSource[] = ['ansi_s3_6', 'iso_389_7', 'device']

export type ArrowSpeechIndexCardProps = {
  result: ArrowSpeechIndexComputeResponse
  className?: string
}

function formatCoveragePercent(coverage: number): string {
  return `${Math.round(coverage * 1000) / 10}%`
}

function sourceLabel(source: ArrowSpeechIndexBandSource): string {
  switch (source) {
    case 'measured':
      return 'Measured'
    case 'interpolated':
      return 'Estimated'
    case 'missing':
      return 'Missing'
  }
}

function sourceBadgeVariant(
  source: ArrowSpeechIndexBandSource,
): 'default' | 'secondary' | 'outline' {
  switch (source) {
    case 'measured':
      return 'secondary'
    case 'interpolated':
      return 'outline'
    case 'missing':
      return 'outline'
  }
}

function formatConvertedSummary(sources: ArrowSpeechIndexAudiogramLevelSources): string | null {
  const total =
    sources.convertedFromSpl.ansi_s3_6 +
    sources.convertedFromSpl.iso_389_7 +
    sources.convertedFromSpl.device
  if (total <= 0) return null
  const activeNames = DISPLAY_SOURCE_ORDER.filter((key) => sources.convertedFromSpl[key] > 0).map(
    formatAudgConversionSource,
  )
  const noun = total === 1 ? 'threshold' : 'thresholds'
  return `${total} ${noun} converted from dB SPL (${activeNames.join(' / ')})`
}

function formatWithheldSplSummary(sources: ArrowSpeechIndexAudiogramLevelSources): string | null {
  if (sources.withheldSpl <= 0) return null
  const noun = sources.withheldSpl === 1 ? 'threshold' : 'thresholds'
  return `${sources.withheldSpl} ${noun} withheld (dB SPL, not convertible)`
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
  const strictHeadline = condition.available ? condition.binaural.strictSiiPercent : null
  const coverage = condition.binaural.coverage
  const levelSources = result.audiogramLevelSources
  const convertedLine = levelSources != null ? formatConvertedSummary(levelSources) : null
  const withheldLine = levelSources != null ? formatWithheldSplSummary(levelSources) : null
  const referenceUnverified = result.procedure?.thresholdReference?.verified === false

  return (
    <Card className={cn(!condition.available && 'opacity-80')}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <CardTitle className="text-base font-medium">{condition.label}</CardTitle>
            {condition.available && coverage > 0 && coverage < 1 ? (
              <Badge variant="outline" className="text-xs font-normal">
                Based on {formatCoveragePercent(coverage)} of speech importance
              </Badge>
            ) : null}
          </div>
          {condition.available && headline != null ? (
            <div className="text-right">
              <span className="text-3xl font-semibold tabular-nums">{headline}</span>
              <p className="text-muted-foreground mt-1 text-xs">
                Strict ANSI SII:{' '}
                {strictHeadline != null ? (
                  <span className="tabular-nums">{strictHeadline}</span>
                ) : (
                  <span>N/A</span>
                )}
              </p>
            </div>
          ) : (
            <Badge variant="outline">Data needed</Badge>
          )}
        </div>
        {convertedLine != null ? (
          <p className="text-muted-foreground text-xs">{convertedLine}</p>
        ) : null}
        {withheldLine != null ? (
          <p className="text-muted-foreground text-xs">{withheldLine}</p>
        ) : null}
        {referenceUnverified ? (
          <p className="text-muted-foreground text-xs">
            Hearing level is converted to SPL for this index with a reference table that is pending
            clinical verification.
          </p>
        ) : null}
        {!condition.available && condition.dataNeededReason != null ? (
          <p className="text-muted-foreground text-sm">{condition.dataNeededReason}</p>
        ) : null}
      </CardHeader>
      {condition.available ? (
        <CardContent className="pt-0">
          <Collapsible open={expanded} onOpenChange={setExpanded}>
            <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-sm">
              {expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
              Per-ear scores & band basis
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-3 space-y-4">
              {(['left', 'right'] as const).map((ear) => {
                const earScore = condition.perEar[ear]
                const label = ear === 'left' ? 'Left' : 'Right'
                return (
                  <div key={ear} className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground font-medium">{label}</span>
                      <div className="text-right">
                        <span className="font-medium tabular-nums">
                          {earScore.percent != null ? earScore.percent : '—'}
                        </span>
                        <p className="text-muted-foreground text-xs">
                          Strict:{' '}
                          {earScore.strictSiiPercent != null ? earScore.strictSiiPercent : 'N/A'}
                        </p>
                      </div>
                    </div>
                    <div className="grid max-h-48 grid-cols-3 gap-1 overflow-y-auto text-xs sm:grid-cols-4">
                      {earScore.bands.map((band) => (
                        <div
                          key={`${ear}-${band.frequencyHz}`}
                          className="flex items-center justify-between gap-1 rounded border px-2 py-1"
                        >
                          <span className="text-muted-foreground tabular-nums">
                            {band.frequencyHz >= 1000
                              ? `${band.frequencyHz / 1000}k`
                              : band.frequencyHz}
                          </span>
                          <Badge variant={sourceBadgeVariant(band.source)} className="text-[10px]">
                            {sourceLabel(band.source)}
                          </Badge>
                        </div>
                      ))}
                    </div>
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
