import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { LabeledSlider } from '@quiver/core-ui/components/ui/labeled-slider'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { CalendarDaysIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export type ArchimedesDifficulty = 1 | 2 | 3 | 4 | 5

export type ArchimedesLeverRowProps = {
  label: string
  value: number
  onValueChange: (value: number) => void
  min: number
  max: number
  step: number
  difficulty: ArchimedesDifficulty
  diffLabels: Record<1 | 2 | 3 | 4 | 5, string>
  unit?: ReactNode
  help?: string
  changed?: boolean
  onReset?: () => void
  /** Scenario accent for changed-field border / reset tint. */
  accentColor?: string
  readOnly?: boolean
  /** When true with readOnly, show — instead of the numeric value. */
  valueUnavailable?: boolean
  action?: ReactNode
  className?: string
}

const badgeBaseClass = 'min-w-6 justify-center px-1.5 tabular-nums'

export function ArchimedesDifficultyBadge({
  difficulty,
  labels,
}: {
  difficulty: ArchimedesDifficulty
  labels: Record<1 | 2 | 3 | 4 | 5, string>
}) {
  const label = labels[difficulty]
  const ariaLabel = `Difficulty ${difficulty}: ${label}`

  let badge: ReactNode
  if (difficulty <= 2) {
    badge = (
      <Badge variant="success" className={badgeBaseClass} aria-label={ariaLabel}>
        {difficulty}
      </Badge>
    )
  } else if (difficulty === 3) {
    badge = (
      <Badge variant="outline" className={badgeBaseClass} aria-label={ariaLabel}>
        {difficulty}
      </Badge>
    )
  } else {
    badge = (
      <Badge variant="destructive" className={badgeBaseClass} aria-label={ariaLabel}>
        {difficulty}
      </Badge>
    )
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{badge}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function ArchimedesLeverRow({
  label,
  value,
  onValueChange,
  min,
  max,
  step,
  difficulty,
  diffLabels,
  unit,
  help,
  changed,
  onReset,
  accentColor,
  readOnly,
  valueUnavailable,
  action,
  className,
}: ArchimedesLeverRowProps) {
  return (
    <LabeledSlider
      label={label}
      value={value}
      onValueChange={onValueChange}
      min={min}
      max={max}
      step={step}
      unit={unit}
      help={help}
      changed={changed}
      onReset={onReset}
      accentColor={accentColor}
      readOnly={readOnly}
      valueUnavailable={valueUnavailable}
      action={action}
      badge={<ArchimedesDifficultyBadge difficulty={difficulty} labels={diffLabels} />}
      className={className}
    />
  )
}

export function ArchimedesLeverScheduleButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Schedule months for ${label}`}
          onClick={onClick}
        >
          <CalendarDaysIcon className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Monthly schedule for {label}</TooltipContent>
    </Tooltip>
  )
}
