import type { StoredScore } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import {
  AXIS_DISPLAY,
  isPersonaKey,
  PERSONA_DISPLAY,
  type AxisKey,
  type PersonaDisplay,
  type PersonaKey,
} from './personaContent.js'

type ParsedResults = {
  topPersonaKey: PersonaKey
  topFit: number
  axisScores: Partial<Record<AxisKey, number>>
  personaFits: Array<{ key: PersonaKey; fit: number; persona: PersonaDisplay }>
}

export function parseClinicPersonaScore(score: StoredScore | undefined): ParsedResults | null {
  if (score == null || score.band == null || !isPersonaKey(score.band)) return null
  const axisScores: Partial<Record<AxisKey, number>> = {}
  const personaFits: ParsedResults['personaFits'] = []
  if (score.subscales != null) {
    for (const [k, v] of Object.entries(score.subscales)) {
      if (k.startsWith('axis_')) {
        axisScores[k.slice(5) as AxisKey] = v
      } else if (k.startsWith('persona_') && isPersonaKey(k.slice(8))) {
        const key = k.slice(8) as PersonaKey
        personaFits.push({ key, fit: v, persona: PERSONA_DISPLAY[key] })
      }
    }
  }
  personaFits.sort((a, b) => b.fit - a.fit)
  return {
    topPersonaKey: score.band,
    topFit: score.value / 100,
    axisScores,
    personaFits,
  }
}

function RadarChart({ axisScores }: { axisScores: Partial<Record<AxisKey, number>> }) {
  const size = 320
  const cx = size / 2
  const cy = size / 2
  const r = size * 0.38
  const n = AXIS_DISPLAY.length
  const angle = (i: number) => -Math.PI / 2 + (2 * Math.PI * i) / n
  const point = (i: number, value: number) => {
    const ratio = (value - 1) / 4
    const a = angle(i)
    return [cx + Math.cos(a) * r * ratio, cy + Math.sin(a) * r * ratio]
  }
  const grid = [1, 2, 3, 4, 5].map((level) => {
    const ratio = (level - 1) / 4
    return AXIS_DISPLAY.map((_, i) => {
      const a = angle(i)
      return [cx + Math.cos(a) * r * ratio, cy + Math.sin(a) * r * ratio]
    })
      .map((p) => p.join(','))
      .join(' ')
  })
  const userPts = AXIS_DISPLAY.map((axis, i) => {
    const v = axisScores[axis.key] ?? 3
    return point(i, v).join(',')
  }).join(' ')
  const labels = AXIS_DISPLAY.map((axis, i) => {
    const a = angle(i)
    const lr = r + 28
    return {
      x: cx + Math.cos(a) * lr,
      y: cy + Math.sin(a) * lr,
      label: axis.title,
      anchor: Math.cos(a) > 0.2 ? 'start' : Math.cos(a) < -0.2 ? 'end' : 'middle',
    }
  })

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="mx-auto">
      {grid.map((g, i) => (
        <polygon
          key={i}
          points={g}
          fill={i === grid.length - 1 ? 'var(--color-muted)' : 'none'}
          stroke="var(--color-border)"
          strokeWidth="1"
          strokeDasharray={i === grid.length - 1 ? 'none' : '2,3'}
        />
      ))}
      {AXIS_DISPLAY.map((_, i) => {
        const a = angle(i)
        return (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={cx + Math.cos(a) * r}
            y2={cy + Math.sin(a) * r}
            stroke="var(--color-border)"
            strokeWidth="1"
          />
        )
      })}
      <polygon
        points={userPts}
        fill="var(--color-primary)"
        fillOpacity={0.2}
        stroke="var(--color-primary)"
        strokeWidth="2"
      />
      {AXIS_DISPLAY.map((axis, i) => {
        const v = axisScores[axis.key] ?? 3
        const [x, y] = point(i, v)
        return <circle key={axis.key} cx={x} cy={y} r="4" fill="var(--color-primary)" />
      })}
      {labels.map((l, i) => (
        <text
          key={i}
          x={l.x}
          y={l.y}
          fontSize="11"
          fontWeight="600"
          fill="var(--color-muted-foreground)"
          textAnchor={l.anchor as 'start' | 'middle' | 'end'}
          dominantBaseline="middle"
        >
          {l.label}
        </text>
      ))}
    </svg>
  )
}

function AxisSpectrum({
  axis,
  score,
}: {
  axis: (typeof AXIS_DISPLAY)[number]
  score: number | undefined
}) {
  const pct = score == null ? 50 : ((score - 1) / 4) * 100
  const bucket =
    score == null ? '—' : score < 2.5 ? axis.lowDesc : score < 3.5 ? axis.midDesc : axis.highDesc

  return (
    <Card>
      <CardContent>
        <div className="mb-2 flex items-baseline justify-between">
          <h4 className="text-foreground font-semibold">{axis.title}</h4>
          <span className="text-muted-foreground font-mono text-sm">
            {score == null ? '—' : score.toFixed(2)} / 5
          </span>
        </div>
        <div className="bg-muted relative h-3 overflow-hidden rounded-full">
          {score != null && (
            <div
              className="bg-primary absolute bottom-0 top-0 rounded-full"
              style={{ left: 0, width: `${pct}%` }}
            />
          )}
        </div>
        <div className="text-muted-foreground mt-2 flex justify-between text-xs">
          <span className="font-medium">{axis.lowLabel}</span>
          <span className="font-medium">{axis.highLabel}</span>
        </div>
        <p className="text-muted-foreground mt-3 text-sm">
          Reads as: <span className="text-foreground font-medium">{bucket}</span>
        </p>
      </CardContent>
    </Card>
  )
}

function PersonaHero({ persona, fit }: { persona: PersonaDisplay; fit: number }) {
  return (
    <Card className="relative overflow-hidden">
      <div className="absolute inset-y-0 left-0 w-1.5" style={{ background: persona.colorVar }} />
      <CardContent className="pl-6">
        <div className="mb-2 flex flex-wrap items-start gap-3">
          <div className="text-5xl">{persona.symbol}</div>
          <div className="min-w-0 flex-1">
            <div className="text-muted-foreground text-xs uppercase tracking-widest">
              Primary persona match
            </div>
            <h2 className="text-foreground text-3xl font-bold">{persona.name}</h2>
            <div className="text-muted-foreground text-sm">aka {persona.original}</div>
          </div>
          <Badge variant="secondary" className="h-6 text-sm">
            {(fit * 100).toFixed(0)}% fit
          </Badge>
        </div>
        <p className="text-foreground mt-4 text-xl font-medium italic">{persona.tagline}</p>
        <p className="text-muted-foreground text-sm font-medium">{persona.summary}</p>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          <div className="bg-muted rounded-xl p-4">
            <div className="text-muted-foreground mb-2 text-xs font-bold uppercase tracking-wide">
              What&apos;s true
            </div>
            <ul className="text-foreground space-y-1 text-sm">
              {persona.whatsTrue.map((t) => (
                <li key={t}>• {t}</li>
              ))}
            </ul>
          </div>
          <div className="bg-muted rounded-xl p-4">
            <div className="text-muted-foreground mb-2 text-xs font-bold uppercase tracking-wide">
              Hidden risk
            </div>
            <p className="text-foreground text-sm font-semibold">{persona.hiddenRisk}</p>
          </div>
          <div className="bg-muted rounded-xl p-4">
            <div className="text-muted-foreground mb-2 text-xs font-bold uppercase tracking-wide">
              Growth moves
            </div>
            <ul className="text-foreground space-y-1 text-sm">
              {persona.growthMoves.map((g) => (
                <li key={g}>• {g}</li>
              ))}
            </ul>
          </div>
        </div>
        <div className="bg-muted mt-4 rounded-xl p-4">
          <div className="text-muted-foreground mb-2 text-xs font-bold uppercase tracking-wide">
            Arrow Focus
          </div>
          <ul className="text-foreground space-y-1 text-sm">
            {persona.arrowFocus.map((a) => (
              <li key={a}>• {a}</li>
            ))}
          </ul>
        </div>
      </CardContent>
    </Card>
  )
}

function RankedPersonas({ ranked }: { ranked: ParsedResults['personaFits'] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Persona match ranking</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-2">
          {ranked.map((r, i) => (
            <div
              key={r.key}
              className={cn(
                'flex items-center gap-3 rounded-xl p-3',
                i === 0 ? 'bg-primary/10' : 'bg-muted',
              )}
            >
              <div className="text-muted-foreground w-7 text-center font-bold">#{i + 1}</div>
              <div className="text-2xl">{r.persona.symbol}</div>
              <div className="min-w-0 flex-1">
                <div className="text-foreground truncate font-semibold">{r.persona.name}</div>
                <div className="text-muted-foreground truncate text-xs italic">
                  {r.persona.tagline}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="bg-muted h-2 w-32 overflow-hidden rounded-full">
                  <div
                    className="h-2 rounded-full"
                    style={{ width: `${r.fit}%`, background: r.persona.colorVar }}
                  />
                </div>
                <div className="text-foreground w-12 text-right font-mono text-sm font-semibold">
                  {r.fit.toFixed(0)}%
                </div>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

export function PersonaResultsView({
  score,
  onRestart,
}: {
  score: StoredScore
  onRestart?: () => void
}) {
  const parsed = parseClinicPersonaScore(score)
  if (parsed == null) {
    return (
      <p className="text-muted-foreground text-sm">Results are not available for this response.</p>
    )
  }
  const topPersona = PERSONA_DISPLAY[parsed.topPersonaKey]

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-muted-foreground text-xs uppercase tracking-widest">
            Assessment Complete
          </div>
          <h1 className="text-foreground text-3xl font-bold">Your clinic&apos;s persona profile</h1>
        </div>
        {onRestart != null && (
          <Button type="button" variant="outline" onClick={onRestart}>
            ↻ Start Over
          </Button>
        )}
      </div>

      <PersonaHero persona={topPersona} fit={parsed.topFit} />

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Six-axis profile</CardTitle>
          </CardHeader>
          <CardContent>
            <RadarChart axisScores={parsed.axisScores} />
            <p className="text-muted-foreground mt-2 text-center text-xs">
              Your average score across each axis (1–5).
            </p>
          </CardContent>
        </Card>
        <RankedPersonas ranked={parsed.personaFits} />
      </div>

      <div className="space-y-3">
        <h3 className="text-foreground font-bold">Where you fall on each axis</h3>
        <div className="grid gap-3 md:grid-cols-2">
          {AXIS_DISPLAY.map((axis) => (
            <AxisSpectrum key={axis.key} axis={axis} score={parsed.axisScores[axis.key]} />
          ))}
        </div>
      </div>
    </div>
  )
}
