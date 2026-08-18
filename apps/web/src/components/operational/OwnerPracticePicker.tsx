import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Label } from '@quiver/core-ui/components/ui/label'

const NETWORK_WIDE = '__network_wide__'
const UNSET = '__unset__'

type OwnerPracticePickerProps = {
  /** Current selection: practice slug, or null for network-wide, or '' for unset. */
  value: string | null | undefined
  /** When true, value null means network-wide (and network option is shown). */
  allowNetworkWide: boolean
  onChange: (next: { practiceSlug: string | null; networkWide: boolean }) => void
  disabled?: boolean
  label?: string
  /** Label for the network-owned option. */
  networkWideLabel?: string
}

/**
 * Leading picker for IWMS create/edit forms.
 * - Practice list from `/api/ops-scope/practices`
 * - Optional "Network-wide" when `allowNetworkWide` (from canOwnNetworkScope)
 * - Hidden when there is only one practice and network-wide is not allowed
 */
export function OwnerPracticePicker({
  value,
  allowNetworkWide,
  onChange,
  disabled,
  label = 'Owner',
  networkWideLabel = 'Network-wide',
}: OwnerPracticePickerProps) {
  const q = useOpsScopePracticesQuery()
  const practices = q.data?.practices ?? []
  const canNetwork = allowNetworkWide && (q.data?.canOwnNetworkScope ?? false)

  // Single practice, no network option → nothing to pick.
  if (!q.isLoading && practices.length <= 1 && !canNetwork) {
    return null
  }

  const selectValue =
    value === null && canNetwork ? NETWORK_WIDE : value != null && value !== '' ? value : UNSET

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={selectValue}
        disabled={disabled || q.isLoading}
        onValueChange={(v) => {
          if (v === NETWORK_WIDE) {
            onChange({ practiceSlug: null, networkWide: true })
          } else if (v === UNSET) {
            onChange({ practiceSlug: null, networkWide: false })
          } else {
            onChange({ practiceSlug: v, networkWide: false })
          }
        }}
      >
        <FieldSelectTrigger>
          <SelectValue placeholder={q.isLoading ? 'Loading…' : 'Select owner'} />
        </FieldSelectTrigger>
        <SelectContent>
          <SelectItem value={UNSET}>Select owner</SelectItem>
          {canNetwork ? <SelectItem value={NETWORK_WIDE}>{networkWideLabel}</SelectItem> : null}
          {practices.map((p) => (
            <SelectItem key={p.orgSlug} value={p.orgSlug}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

type AppliesToPracticesPickerProps = {
  value: string[]
  onChange: (slugs: string[]) => void
  disabled?: boolean
}

/** Multiselect of portfolio practices; empty = all. */
export function AppliesToPracticesPicker({
  value,
  onChange,
  disabled,
}: AppliesToPracticesPickerProps) {
  const q = useOpsScopePracticesQuery()
  const practices = q.data?.practices ?? []

  return (
    <Field>
      <FieldLabel>Applies to practices (empty = all)</FieldLabel>
      <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3">
        {practices.length === 0 ? (
          <p className="text-muted-foreground text-sm">No practices in portfolio.</p>
        ) : (
          practices.map((p) => {
            const checked = value.includes(p.orgSlug)
            return (
              <div key={p.orgSlug} className="flex items-center gap-2">
                <Checkbox
                  id={`ops-prac-${p.orgSlug}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={(v) => {
                    const next =
                      v === true ? [...value, p.orgSlug] : value.filter((s) => s !== p.orgSlug)
                    onChange(next)
                  }}
                />
                <Label htmlFor={`ops-prac-${p.orgSlug}`} className="font-normal">
                  {p.name}
                </Label>
              </div>
            )
          })
        )}
      </div>
    </Field>
  )
}
