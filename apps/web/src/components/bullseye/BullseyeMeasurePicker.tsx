import {
  formatMeasureOptionLabel,
  formatRemSessionGroupLabel,
  groupRemMeasuresForPicker,
  pickDefaultMeasurePair,
  resolveRemPickerSlug,
} from '@/components/bullseye/bullseyeMeasureUtils'
import type { CdrPatientMeasureItem } from '@quiver/types'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useEffect } from 'react'

type BullseyeMeasurePickerProps = {
  measures: CdrPatientMeasureItem[]
  audgMeasureSlug: string | null
  remsMeasureSlug: string | null
  onAudgMeasureSlugChange: (slug: string | null) => void
  onRemsMeasureSlugChange: (slug: string | null) => void
}

export function BullseyeMeasurePicker({
  measures,
  audgMeasureSlug,
  remsMeasureSlug,
  onAudgMeasureSlugChange,
  onRemsMeasureSlugChange,
}: BullseyeMeasurePickerProps) {
  const audgMeasures = measures.filter((m) => m.typeCode === 'AUDG')
  const remSessionGroups = groupRemMeasuresForPicker(measures)
  const remPickerValue = resolveRemPickerSlug(remsMeasureSlug, remSessionGroups)

  useEffect(() => {
    if (audgMeasureSlug != null && remsMeasureSlug != null) return
    const defaults = pickDefaultMeasurePair(measures)
    if (audgMeasureSlug == null && defaults.audgMeasureSlug != null) {
      onAudgMeasureSlugChange(defaults.audgMeasureSlug)
    }
    if (remsMeasureSlug == null && defaults.remsMeasureSlug != null) {
      onRemsMeasureSlugChange(defaults.remsMeasureSlug)
    }
  }, [audgMeasureSlug, measures, onAudgMeasureSlugChange, onRemsMeasureSlugChange, remsMeasureSlug])

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label>Audiogram measure</Label>
        <Select
          value={audgMeasureSlug ?? ''}
          onValueChange={(v) => onAudgMeasureSlugChange(v.length > 0 ? v : null)}
          disabled={audgMeasures.length === 0}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select AUDG measure" />
          </SelectTrigger>
          <SelectContent>
            {audgMeasures.map((m) => (
              <SelectItem key={m.slug} value={m.slug} data-slug={m.slug}>
                {formatMeasureOptionLabel(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-2">
        <Label>REM measure</Label>
        <Select
          value={remPickerValue ?? ''}
          onValueChange={(v) => onRemsMeasureSlugChange(v.length > 0 ? v : null)}
          disabled={remSessionGroups.length === 0}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select REM session" />
          </SelectTrigger>
          <SelectContent>
            {remSessionGroups.map((group) => (
              <SelectItem key={group.key} value={group.primarySlug} data-slug={group.primarySlug}>
                {formatRemSessionGroupLabel(group)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
