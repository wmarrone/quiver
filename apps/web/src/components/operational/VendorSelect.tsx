import { VendorForm } from '@/components/operational/VendorForm'
import { UNKNOWN_VENDOR, vendorLabel } from '@/components/operational/masterDataLabels'
import {
  ASSIGNABLE_MASTER_DATA_KEY,
  useAssignableMasterData,
  type AssignableSource,
} from '@/hooks/useAssignableMasterData'
import { useVendorsList } from '@/hooks/useVendors'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@quiver/core-ui/components/ui/combobox'
import { useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'

type VendorItem = {
  value: string
  label: string
}

type VendorSelectProps = {
  value: string
  onChange: (slug: string) => void
  /**
   * Label for `value` taken from the record being edited. Lets a rolled-up record name a
   * vendor that is not in the caller's vendor list.
   */
  currentLabel?: string
  /** When set, options are the record owner's vendors instead of the caller's directory. */
  source?: AssignableSource
  id?: string
  placeholder?: string
  disabled?: boolean
}

export function VendorSelect({
  value,
  onChange,
  currentLabel,
  source,
  id,
  placeholder = 'Select vendor',
  disabled = false,
}: VendorSelectProps) {
  const queryClient = useQueryClient()
  // Include deactivated so a current value (e.g. on an existing contract) can
  // resolve to a display name; selectable items stay active-only below.
  const vendorsQuery = useVendorsList({ includeDeactivated: true }, { enabled: source == null })
  const assignableQuery = useAssignableMasterData(source)
  const assignable = assignableQuery.data
  const ownerName = assignable?.ownerName ?? 'this practice'
  const canCreate = source == null || assignable?.canCreateInline === true
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [createInitialName, setCreateInitialName] = useState('')
  const [comboboxOpen, setComboboxOpen] = useState(false)

  const items = useMemo((): VendorItem[] => {
    const vendors = vendorsQuery.data ?? []
    const mapped =
      source != null
        ? (assignable?.vendors ?? []).map((v) => ({ value: v.slug, label: v.name }))
        : vendors
            .filter((v) => v.deactivatedAt == null)
            .map((v) => ({
              value: v.slug,
              label: v.name,
            }))
    if (value.length > 0 && !mapped.some((i) => i.value === value)) {
      const current = source == null ? vendors.find((v) => v.slug === value) : undefined
      const loading = source != null ? assignableQuery.isLoading : vendorsQuery.isLoading
      const label =
        currentLabel ??
        (current != null
          ? vendorLabel(current.name, current.deactivatedAt != null)
          : loading
            ? ''
            : UNKNOWN_VENDOR)
      mapped.push({ value, label })
    }
    return mapped
  }, [
    source,
    assignable,
    assignableQuery.isLoading,
    vendorsQuery.data,
    vendorsQuery.isLoading,
    value,
    currentLabel,
  ])

  const selected = useMemo(
    () => (value.length > 0 ? (items.find((i) => i.value === value) ?? null) : null),
    [items, value],
  )

  function openCreateForm() {
    setCreateInitialName(query)
    setComboboxOpen(false)
    setFormOpen(true)
  }

  return (
    <>
      <Combobox
        items={items}
        value={selected}
        onValueChange={(item) => {
          onChange(item?.value ?? '')
        }}
        onInputValueChange={(next) => setQuery(next)}
        itemToStringLabel={(item) => item.label}
        isItemEqualToValue={(a, b) => a.value === b.value}
        open={comboboxOpen}
        onOpenChange={setComboboxOpen}
        disabled={disabled}
        id={id}
      >
        <ComboboxInput
          className="w-full"
          placeholder={placeholder}
          showClear={value.length > 0}
          disabled={disabled}
        />
        <ComboboxContent className="w-(--anchor-width)">
          <ComboboxEmpty>
            {query.trim().length > 0 && canCreate ? (
              <button
                type="button"
                className="text-foreground hover:bg-accent w-full rounded-md px-2 py-1.5 text-left text-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={openCreateForm}
              >
                No matches — add &ldquo;{query.trim()}&rdquo;
              </button>
            ) : source != null && query.trim().length === 0 ? (
              <span>No vendors for {ownerName} yet.</span>
            ) : (
              <span>No vendors found.</span>
            )}
          </ComboboxEmpty>
          <ComboboxList>
            {(item: VendorItem) => (
              <ComboboxItem key={item.value} value={item}>
                {item.label}
              </ComboboxItem>
            )}
          </ComboboxList>
          <div className="border-t p-1">
            {canCreate ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="w-full justify-start gap-2"
                onMouseDown={(e) => e.preventDefault()}
                onClick={openCreateForm}
              >
                <Plus className="size-4" />
                Add new vendor
              </Button>
            ) : assignable != null ? (
              <p className="text-muted-foreground px-2 py-1.5 text-xs">
                Vendors for {ownerName} are added at the practice. Switch to {ownerName} to add one.
              </p>
            ) : null}
          </div>
        </ComboboxContent>
      </Combobox>
      {source != null && assignableQuery.isError ? (
        <p className="text-muted-foreground mt-1 text-xs" role="status">
          Couldn&rsquo;t load vendors for {ownerName}.
        </p>
      ) : null}

      <VendorForm
        open={formOpen}
        onOpenChange={setFormOpen}
        vendor={null}
        initialName={createInitialName}
        onCreated={(created) => {
          void queryClient.invalidateQueries({ queryKey: [ASSIGNABLE_MASTER_DATA_KEY] })
          onChange(created.slug)
          setFormOpen(false)
        }}
      />
    </>
  )
}
