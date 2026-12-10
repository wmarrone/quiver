import {
  HIDDEN_LINKED_CONTRACT_LABEL,
  formatContractLinkOptionLabel,
} from '@/components/operational/linkedContractOptions'
import type { ExternalCredentialLinkedContract, VendorContractResponse } from '@quiver/types'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'

const NONE_VALUE = '__none__'
const KEEP_HIDDEN_VALUE = '__keep_hidden__'

export type LinkedContractSelection =
  | { kind: 'unchanged' }
  | { kind: 'none' }
  | { kind: 'slug'; slug: string }

type LinkedContractSelectProps = {
  id: string
  eligibleContracts: readonly VendorContractResponse[]
  /** All visible contracts (including deactivated) for resolving an existing inactive/stale link label. */
  allContractsBySlug?: ReadonlyMap<string, VendorContractResponse>
  /** Existing link state on edit; null on create or when previously unlinked. */
  existingLink?: ExternalCredentialLinkedContract | null
  selection: LinkedContractSelection
  onChange: (next: LinkedContractSelection) => void
  disabled?: boolean
}

/**
 * Optional linked-contract selector for practice/location credentials (QVR-201 R3 / AC8 / AC9 / F1).
 * Never renders a raw contract slug and leaks zero contract metadata when `existingLink.visible === false`.
 */
export function LinkedContractSelect({
  id,
  eligibleContracts,
  allContractsBySlug,
  existingLink = null,
  selection,
  onChange,
  disabled = false,
}: LinkedContractSelectProps) {
  const existingVisibleSlug = existingLink?.visible === true ? existingLink.slug : null
  const existingInEligible =
    existingVisibleSlug != null && eligibleContracts.some((c) => c.slug === existingVisibleSlug)

  const currentSelectValue = (() => {
    if (selection.kind === 'none') return NONE_VALUE
    if (selection.kind === 'slug') return selection.slug
    if (existingLink == null) return NONE_VALUE
    if (!existingLink.visible) return KEEP_HIDDEN_VALUE
    return existingLink.slug
  })()

  const currentUnlistedLabel =
    existingVisibleSlug != null && !existingInEligible
      ? (() => {
          const matched = allContractsBySlug?.get(existingVisibleSlug)
          return matched != null
            ? `${formatContractLinkOptionLabel(matched)} (current)`
            : 'Current linked contract'
        })()
      : null

  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>Linked contract (optional)</Label>
      <Select
        value={currentSelectValue}
        disabled={disabled}
        onValueChange={(next) => {
          if (next === NONE_VALUE) {
            onChange({ kind: 'none' })
          } else if (next === KEEP_HIDDEN_VALUE) {
            onChange({ kind: 'unchanged' })
          } else {
            onChange({ kind: 'slug', slug: next })
          }
        }}
      >
        <SelectTrigger id={id} aria-label="Linked contract (optional)">
          <SelectValue placeholder="None" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE_VALUE}>None</SelectItem>
          {existingLink != null && !existingLink.visible ? (
            <SelectItem value={KEEP_HIDDEN_VALUE}>{HIDDEN_LINKED_CONTRACT_LABEL}</SelectItem>
          ) : null}
          {existingVisibleSlug != null && currentUnlistedLabel != null ? (
            <SelectItem value={existingVisibleSlug}>{currentUnlistedLabel}</SelectItem>
          ) : null}
          {eligibleContracts.map((c) => (
            <SelectItem key={c.slug} value={c.slug}>
              {formatContractLinkOptionLabel(c)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {existingLink?.visible === true && !existingLink.active ? (
        <p className="text-xs text-amber-700 dark:text-amber-400" role="status">
          Inactive contract — you can keep this link, clear it, or pick an active contract.
        </p>
      ) : null}
      {existingLink?.visible === true && existingLink.needsRelink ? (
        <p className="text-xs text-amber-700 dark:text-amber-400" role="status">
          No longer covers this location, needs relink.
        </p>
      ) : null}
    </div>
  )
}
