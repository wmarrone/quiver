import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Field, FieldDescription, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { useEffect, useRef } from 'react'

const NETWORK_WIDE = '__network_wide__'
const UNSET = '__unset__'

/** True only when the user named a practice or explicitly chose Network-wide. */
export function isExplicitOwnerChosen(opts: {
  networkWide: boolean
  ownerPracticeSlug: string | null | undefined
}): boolean {
  if (opts.networkWide) return true
  return (opts.ownerPracticeSlug?.trim() ?? '').length > 0
}

/**
 * Shared ops-scope read for create forms. When `noAttachableOwner`, hide the rest
 * of the create form (zero practices and no Network-wide option).
 */
export function usePracticeOwnerAvailability(allowNetworkWide: boolean) {
  const q = useOpsScopePracticesQuery()
  const practices = q.data?.practices ?? []
  const canNetwork = allowNetworkWide && (q.data?.canOwnNetworkScope ?? false)
  return {
    isLoading: q.isLoading,
    practices,
    canNetwork,
    noAttachableOwner: !q.isLoading && practices.length === 0 && !canNetwork,
  }
}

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
 * - Always visible for portfolio: zero → empty state; one → locked name; many → required select
 * - Never hides a single practice (that hid Network owners and left creates looking Network-owned)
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
  const singlePractice = practices.length === 1 ? practices[0]! : null
  const lockSingle = singlePractice != null && !canNetwork
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  // Auto-bind the only reachable practice so create POSTs include ownerPracticeSlug.
  useEffect(() => {
    if (q.isLoading || !lockSingle || singlePractice == null) return
    if (value === singlePractice.orgSlug) return
    onChangeRef.current({ practiceSlug: singlePractice.orgSlug, networkWide: false })
  }, [q.isLoading, lockSingle, singlePractice, value])

  if (q.isLoading) {
    return (
      <Field>
        <FieldLabel>{label}</FieldLabel>
        <Input disabled value="Loading…" readOnly />
      </Field>
    )
  }

  if (practices.length === 0 && !canNetwork) {
    return (
      <Field>
        <FieldLabel>{label}</FieldLabel>
        <p className="text-muted-foreground text-sm" role="status">
          No practices in your portfolio to attach this record to. Link a practice under this
          network first.
        </p>
      </Field>
    )
  }

  if (lockSingle && singlePractice != null) {
    return (
      <Field>
        <FieldLabel>{label}</FieldLabel>
        <Input
          value={singlePractice.name}
          readOnly
          disabled={disabled}
          aria-label={`${label}: ${singlePractice.name}`}
        />
        <FieldDescription>
          This record will belong to {singlePractice.name}.
        </FieldDescription>
      </Field>
    )
  }

  const selectValue =
    value === null && canNetwork ? NETWORK_WIDE : value != null && value !== '' ? value : UNSET

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={selectValue}
        disabled={disabled}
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
          <SelectValue placeholder="Select owner" />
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
      {!canNetwork ? (
        <FieldDescription>Choose which practice owns this record.</FieldDescription>
      ) : null}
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
