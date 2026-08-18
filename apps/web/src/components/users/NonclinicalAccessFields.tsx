import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { useSessionQuery } from '@/hooks/useSession'
import type { NonclinicalScopeKey, OperatingUnitKind } from '@quiver/types'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Field,
  FieldDescription,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { useMemo } from 'react'

export type NonclinicalAccessValue = {
  nonclinicalScope: NonclinicalScopeKey
  operatingUnitSlugs: string[]
}

type NonclinicalAccessFieldsProps = {
  value: NonclinicalAccessValue
  onChange: (next: NonclinicalAccessValue) => void
  disabled?: boolean
  /** When false, hide the control (e.g. non-practice membership). */
  visible?: boolean
  idPrefix?: string
  /** Override the unit picker (e.g. membership in another org). */
  units?: { slug: string; name: string }[]
  allowPracticeWide?: boolean
  entirePracticeLabel?: string
  onlyKind?: OperatingUnitKind
}

export function NonclinicalAccessFields({
  value,
  onChange,
  disabled = false,
  visible = true,
  idPrefix = 'nonclinical',
  units: unitsOverride,
  allowPracticeWide: allowPracticeWideOverride,
  entirePracticeLabel = 'Entire practice',
  onlyKind,
}: NonclinicalAccessFieldsProps) {
  const { data: session } = useSessionQuery()
  const unitsQuery = useOperatingUnitsList({})
  const callerKind = session?.principal.nonclinicalScopeKind ?? 'unrestricted'
  const callerSlugs = session?.principal.operatingUnitSlugs ?? []
  const allowPracticeWide = allowPracticeWideOverride ?? callerKind !== 'units'
  const units = useMemo(() => {
    if (unitsOverride != null) return unitsOverride
    const rows = (unitsQuery.data ?? []).filter(
      (u) => u.deactivatedAt == null && (onlyKind == null || u.kind === onlyKind),
    )
    if (callerKind === 'units') {
      const mine = new Set(callerSlugs)
      return rows.filter((u) => mine.has(u.slug))
    }
    return rows.map((u) => ({ slug: u.slug, name: u.name }))
  }, [unitsOverride, unitsQuery.data, callerKind, callerSlugs, onlyKind])

  if (!visible) {
    return null
  }

  function setScope(next: NonclinicalScopeKey) {
    if (next === 'units') {
      onChange({
        nonclinicalScope: 'units',
        operatingUnitSlugs:
          value.operatingUnitSlugs.length > 0
            ? value.operatingUnitSlugs
            : units.map((u) => u.slug).slice(0, 1),
      })
      return
    }
    onChange({ nonclinicalScope: next, operatingUnitSlugs: [] })
  }

  return (
    <Field>
      <FieldLabel>Non-clinical access</FieldLabel>
      <FieldDescription>
        Controls IWMS, user admin, planner actuals, and reporting hours. Clinical charts stay
        practice-wide.
      </FieldDescription>
      <RadioGroup
        value={value.nonclinicalScope}
        onValueChange={(v) => setScope(v as NonclinicalScopeKey)}
        className="mt-2 gap-3"
        disabled={disabled}
      >
        <div className="flex items-start gap-2">
          <RadioGroupItem value="none" id={`${idPrefix}-none`} disabled={disabled} />
          <div className="flex flex-col gap-0.5">
            <Label htmlFor={`${idPrefix}-none`} className="font-normal">
              None
            </Label>
            <p className="text-muted-foreground text-xs">
              Clinical access only until an admin grants units or the whole practice.
            </p>
          </div>
        </div>
        {allowPracticeWide || value.nonclinicalScope === 'practice' ? (
          <div className="flex items-start gap-2">
            <RadioGroupItem value="practice" id={`${idPrefix}-practice`} disabled={disabled} />
            <div className="flex flex-col gap-0.5">
              <Label htmlFor={`${idPrefix}-practice`} className="font-normal">
                {entirePracticeLabel}
              </Label>
              <p className="text-muted-foreground text-xs">
                Current and future operating units, including unassigned locations.
              </p>
            </div>
          </div>
        ) : null}
        <div className="flex items-start gap-2">
          <RadioGroupItem value="units" id={`${idPrefix}-units`} disabled={disabled} />
          <div className="flex flex-col gap-0.5">
            <Label htmlFor={`${idPrefix}-units`} className="font-normal">
              Selected operating units
            </Label>
            <p className="text-muted-foreground text-xs">
              Only the units checked below. Unassigned locations are excluded.
            </p>
          </div>
        </div>
      </RadioGroup>
      {value.nonclinicalScope === 'units' ? (
        <div className="mt-2 flex max-h-36 flex-col gap-2 overflow-y-auto rounded-md border p-3">
          {units.length === 0 ? (
            <p className="text-muted-foreground text-sm">No operating units available to grant.</p>
          ) : (
            units.map((ou) => {
              const checked = value.operatingUnitSlugs.includes(ou.slug)
              return (
                <label key={ou.slug} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={(v) => {
                      const on = v === true
                      const next = on
                        ? [...value.operatingUnitSlugs, ou.slug]
                        : value.operatingUnitSlugs.filter((s) => s !== ou.slug)
                      onChange({ nonclinicalScope: 'units', operatingUnitSlugs: next })
                    }}
                  />
                  <span>{ou.name}</span>
                </label>
              )
            })
          )}
        </div>
      ) : null}
    </Field>
  )
}
