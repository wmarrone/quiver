import { VendorForm } from '@/components/operational/VendorForm'
import { UNKNOWN_VENDOR, vendorLabel } from '@/components/operational/masterDataLabels'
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
  id?: string
  placeholder?: string
  disabled?: boolean
}

export function VendorSelect({
  value,
  onChange,
  currentLabel,
  id,
  placeholder = 'Select vendor',
  disabled = false,
}: VendorSelectProps) {
  // Include deactivated so a current value (e.g. on an existing contract) can
  // resolve to a display name; selectable items stay active-only below.
  const vendorsQuery = useVendorsList({ includeDeactivated: true })
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [createInitialName, setCreateInitialName] = useState('')
  const [comboboxOpen, setComboboxOpen] = useState(false)

  const items = useMemo((): VendorItem[] => {
    const vendors = vendorsQuery.data ?? []
    const mapped = vendors
      .filter((v) => v.deactivatedAt == null)
      .map((v) => ({
        value: v.slug,
        label: v.name,
      }))
    if (value.length > 0 && !mapped.some((i) => i.value === value)) {
      const current = vendors.find((v) => v.slug === value)
      const label =
        currentLabel ??
        (current != null
          ? vendorLabel(current.name, current.deactivatedAt != null)
          : vendorsQuery.isLoading
            ? ''
            : UNKNOWN_VENDOR)
      mapped.push({ value, label })
    }
    return mapped
  }, [vendorsQuery.data, vendorsQuery.isLoading, value, currentLabel])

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
            {query.trim().length > 0 ? (
              <button
                type="button"
                className="text-foreground hover:bg-accent w-full rounded-md px-2 py-1.5 text-left text-sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={openCreateForm}
              >
                No matches — add &ldquo;{query.trim()}&rdquo;
              </button>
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
          </div>
        </ComboboxContent>
      </Combobox>

      <VendorForm
        open={formOpen}
        onOpenChange={setFormOpen}
        vendor={null}
        initialName={createInitialName}
        onCreated={(created) => {
          onChange(created.slug)
          setFormOpen(false)
        }}
      />
    </>
  )
}
