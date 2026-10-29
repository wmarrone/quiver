import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import type { locationFormSchema } from '@quiver/types'
import { Controller, type Control } from 'react-hook-form'
import type { z } from 'zod'

const UNSET = '__unset__'

type LocationFormInput = z.input<typeof locationFormSchema>
type LocationFormOutput = z.output<typeof locationFormSchema>

export type LocationUnitSessionStatus = 'loading' | 'error' | 'absent' | 'ready'
export type LocationUnitListStatus = 'loading' | 'error' | 'success'

type LocationOperatingUnitChoice = {
  slug: string
  name: string
}

const SELECT_PRACTICE = 'Select a practice before assigning an operating unit.'
const OPTIONAL_HELPER = 'Optional. Leave unassigned unless this practice uses operating units.'
const CHOOSE_HELPER = 'Choose one of your operating units.'
const EMPTY_GRANT =
  'No operating units are available for you in this practice. A practice administrator can grant you access to one.'
const LOADING_UNITS = 'Loading operating units.'
const UNITS_ERROR = 'Could not load operating units. Reload and try again.'
const SESSION_LOADING = 'Loading your access.'
const SESSION_UNKNOWN = 'Could not confirm your access. Reload and try again.'

export function readLocationUnitSessionStatus(query: {
  isError: boolean
  isSuccess: boolean
  data: { principal?: unknown } | null | undefined
}): LocationUnitSessionStatus {
  if (query.isError) return 'error'
  if (!query.isSuccess) return 'loading'
  if (query.data?.principal == null) return 'absent'
  return 'ready'
}

export function readLocationUnitListStatus(query: {
  isError: boolean
  isSuccess: boolean
}): LocationUnitListStatus {
  if (query.isError) return 'error'
  if (query.isSuccess) return 'success'
  return 'loading'
}

type FieldModelInput = {
  sessionStatus: LocationUnitSessionStatus
  scopeKind: string | null | undefined
  unitsStatus: LocationUnitListStatus
  practiceSelected: boolean
  grantedCount: number
}

type FieldModel = {
  label: string
  placeholder: string
  helper: string
  offerUnassigned: boolean
}

function closedField(helper: string): FieldModel {
  return {
    label: 'Operating unit',
    placeholder: 'Select an operating unit',
    helper,
    offerUnassigned: false,
  }
}

function requiredHelper(input: FieldModelInput): string {
  if (!input.practiceSelected) return SELECT_PRACTICE
  if (input.unitsStatus === 'loading') return LOADING_UNITS
  if (input.unitsStatus === 'error') return UNITS_ERROR
  if (input.grantedCount === 0) return EMPTY_GRANT
  return CHOOSE_HELPER
}

/**
 * Client mirror of the unit-scoped location writes.
 * The server remains the authority: create checks at locationController.ts:528-543
 * and patch checks at :702-746 (400 when the unit is omitted or cleared, 404 when
 * the unit is outside the grant or the location's unit is null).
 */
function locationOperatingUnitFieldModel(input: FieldModelInput): FieldModel {
  if (input.sessionStatus === 'loading') return closedField(SESSION_LOADING)
  if (input.sessionStatus !== 'ready') return closedField(SESSION_UNKNOWN)
  if (input.scopeKind === 'units') {
    return {
      label: 'Operating unit',
      placeholder: 'Select an operating unit',
      helper: requiredHelper(input),
      offerUnassigned: false,
    }
  }
  return {
    label: 'Operating unit (optional)',
    placeholder: 'Unassigned',
    helper: input.practiceSelected ? OPTIONAL_HELPER : SELECT_PRACTICE,
    offerUnassigned: true,
  }
}

/** True when the form must not call create or update. */
export function refuseLocationSubmitWithoutUnit(input: {
  sessionStatus: LocationUnitSessionStatus
  scopeKind: string | null | undefined
  unitsStatus: LocationUnitListStatus
  slug: string | null | undefined
  grantedSlugs: readonly string[]
}): boolean {
  if (input.sessionStatus !== 'ready') return true
  if (input.scopeKind !== 'units') return false
  if (input.unitsStatus !== 'success') return true
  const trimmed = input.slug?.trim() ?? ''
  if (trimmed.length === 0) return true
  return !input.grantedSlugs.includes(trimmed)
}

/** Field-error sentence when submit is blocked. Null when the write may proceed. */
export function locationUnitSubmitBlockMessage(input: {
  sessionStatus: LocationUnitSessionStatus
  scopeKind: string | null | undefined
  unitsStatus: LocationUnitListStatus
  slug: string | null | undefined
  grantedSlugs: readonly string[]
  practiceSelected: boolean
}): string | null {
  if (!refuseLocationSubmitWithoutUnit(input)) return null
  if (input.sessionStatus === 'loading') return SESSION_LOADING
  if (input.sessionStatus !== 'ready') return SESSION_UNKNOWN
  if (!input.practiceSelected) return SELECT_PRACTICE
  if (input.unitsStatus === 'loading') return LOADING_UNITS
  if (input.unitsStatus === 'error') return UNITS_ERROR
  if (input.grantedSlugs.length === 0) return EMPTY_GRANT
  return CHOOSE_HELPER
}

type LocationOperatingUnitFieldProps = {
  control: Control<LocationFormInput, unknown, LocationFormOutput>
  disabled: boolean
  sessionStatus: LocationUnitSessionStatus
  scopeKind: string | null | undefined
  unitsStatus: LocationUnitListStatus
  practiceSelected: boolean
  units: readonly LocationOperatingUnitChoice[]
}

export function LocationOperatingUnitField({
  control,
  disabled,
  sessionStatus,
  scopeKind,
  unitsStatus,
  practiceSelected,
  units,
}: LocationOperatingUnitFieldProps) {
  const model = locationOperatingUnitFieldModel({
    sessionStatus,
    scopeKind,
    unitsStatus,
    practiceSelected,
    grantedCount: units.length,
  })
  return (
    <Controller
      name="operatingUnitSlug"
      control={control}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel>{model.label}</FieldLabel>
          <Select
            value={selectValue(field.value, model.offerUnassigned)}
            onValueChange={(next) => field.onChange(next === UNSET ? '' : next)}
            disabled={disabled}
          >
            <FieldSelectTrigger className="w-full" ref={field.ref}>
              <SelectValue placeholder={model.placeholder} />
            </FieldSelectTrigger>
            <SelectContent>
              {model.offerUnassigned ? <SelectItem value={UNSET}>Unassigned</SelectItem> : null}
              {units.map((unit) => (
                <SelectItem key={unit.slug} value={unit.slug}>
                  {unit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>{model.helper}</FieldDescription>
          <FieldError errors={fieldState.error ? [fieldState.error] : []} />
        </Field>
      )}
    />
  )
}

function selectValue(raw: string | null | undefined, offerUnassigned: boolean): string {
  const trimmed = raw?.trim() ?? ''
  if (trimmed.length > 0) return trimmed
  return offerUnassigned ? UNSET : ''
}
