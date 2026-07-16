import { Badge } from '@quiver/core-ui/components/ui/badge'
import { LabeledSlider } from '@quiver/core-ui/components/ui/labeled-slider'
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
  readOnly?: boolean
  action?: ReactNode
  className?: string
}

export function ArchimedesDifficultyBadge({
  difficulty,
  labels,
}: {
  difficulty: ArchimedesDifficulty
  labels: Record<1 | 2 | 3 | 4 | 5, string>
}) {
  const text = labels[difficulty].toUpperCase()
  if (difficulty <= 2) {
    return (
      <Badge
        variant="secondary"
        className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-400"
      >
        {text}
      </Badge>
    )
  }
  if (difficulty === 3) {
    return <Badge variant="outline">{text}</Badge>
  }
  return <Badge variant="destructive">{text}</Badge>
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
  readOnly,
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
      readOnly={readOnly}
      action={action}
      badge={<ArchimedesDifficultyBadge difficulty={difficulty} labels={diffLabels} />}
      className={className}
    />
  )
}
