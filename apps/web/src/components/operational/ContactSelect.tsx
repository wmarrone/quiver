import { ContactForm } from '@/components/operational/ContactForm'
import { UNKNOWN_CONTACT, contactLabel } from '@/components/operational/masterDataLabels'
import { useContactsList } from '@/hooks/useContacts'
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

type ContactItem = {
  value: string
  label: string
}

type ContactSelectProps = {
  value: string
  onChange: (slug: string) => void
  /**
   * Label for `value` taken from the record being edited. Lets a rolled-up record name a
   * contact that is not in the caller's contact list.
   */
  currentLabel?: string
  id?: string
  placeholder?: string
  disabled?: boolean
}

export function ContactSelect({
  value,
  onChange,
  currentLabel,
  id,
  placeholder = 'Select contact',
  disabled = false,
}: ContactSelectProps) {
  // Include deactivated so a current value can resolve to a display name;
  // selectable items stay active-only below.
  const contactsQuery = useContactsList({ includeDeactivated: true })
  const [query, setQuery] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [createInitialName, setCreateInitialName] = useState('')
  const [comboboxOpen, setComboboxOpen] = useState(false)

  const items = useMemo((): ContactItem[] => {
    const contacts = contactsQuery.data ?? []
    const mapped = contacts
      .filter((c) => c.deactivatedAt == null)
      .map((c) => ({
        value: c.slug,
        label: contactLabel(c.displayName, c.title),
      }))
    if (value.length > 0 && !mapped.some((i) => i.value === value)) {
      const current = contacts.find((c) => c.slug === value)
      const label =
        currentLabel ??
        (current != null
          ? contactLabel(current.displayName, current.title, current.deactivatedAt != null)
          : contactsQuery.isLoading
            ? ''
            : UNKNOWN_CONTACT)
      mapped.push({ value, label })
    }
    return mapped
  }, [contactsQuery.data, contactsQuery.isLoading, value, currentLabel])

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
              <span>No contacts found.</span>
            )}
          </ComboboxEmpty>
          <ComboboxList>
            {(item: ContactItem) => (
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
              Add new contact
            </Button>
          </div>
        </ComboboxContent>
      </Combobox>

      <ContactForm
        open={formOpen}
        onOpenChange={setFormOpen}
        contact={null}
        initialName={createInitialName}
        onCreated={(created) => {
          onChange(created.slug)
          setFormOpen(false)
        }}
      />
    </>
  )
}
