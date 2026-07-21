import { buildUnifiedUserRoster } from '@/components/users/buildUnifiedUserRoster'
import { useCdrEhrUsersList } from '@/hooks/useCdrEhrUsers'
import { useUsersList } from '@/hooks/useUsers'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '@quiver/core-ui/components/ui/combobox'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { useMemo, useState } from 'react'

const EHR_PREFIX = 'ehr:'

export function encodeEhrAssignee(ehrUserSlug: string): string {
  return `${EHR_PREFIX}${ehrUserSlug}`
}

export function parseAssigneeSelection(value: string): {
  kind: 'none' | 'user' | 'ehr'
  slug: string
} {
  if (value.length === 0) return { kind: 'none', slug: '' }
  if (value.startsWith(EHR_PREFIX)) {
    return { kind: 'ehr', slug: value.slice(EHR_PREFIX.length) }
  }
  return { kind: 'user', slug: value }
}

type AssigneeItem = {
  value: string
  label: string
  source: 'user' | 'ehr' | 'linked'
}

type AssigneeSelectProps = {
  value: string
  onChange: (encoded: string) => void
  id?: string
  placeholder?: string
  disabled?: boolean
}

export function AssigneeSelect({
  value,
  onChange,
  id,
  placeholder = 'Select assignee',
  disabled = false,
}: AssigneeSelectProps) {
  const usersQuery = useUsersList({ includeDeactivated: false })
  const ehrQuery = useCdrEhrUsersList({ includeDeactivated: false })
  const [comboboxOpen, setComboboxOpen] = useState(false)

  const items = useMemo((): AssigneeItem[] => {
    const roster = buildUnifiedUserRoster(usersQuery.data ?? [], ehrQuery.data ?? [])
    const mapped: AssigneeItem[] = []
    for (const row of roster) {
      if (row.kind === 'ehr_only' && row.ehrUser != null) {
        mapped.push({
          value: encodeEhrAssignee(row.ehrUser.slug),
          label: row.displayName,
          source: 'ehr',
        })
      } else if (row.quiverUser != null) {
        mapped.push({
          value: row.quiverUser.slug,
          label: row.displayName,
          source: row.kind === 'linked' ? 'linked' : 'user',
        })
      }
    }
    if (value.length > 0 && !mapped.some((i) => i.value === value)) {
      const parsed = parseAssigneeSelection(value)
      mapped.push({
        value,
        label: parsed.slug.length > 0 ? parsed.slug : value,
        source: parsed.kind === 'ehr' ? 'ehr' : 'user',
      })
    }
    return mapped
  }, [usersQuery.data, ehrQuery.data, value])

  const selected = useMemo(
    () => (value.length > 0 ? (items.find((i) => i.value === value) ?? null) : null),
    [items, value],
  )

  return (
    <Combobox
      items={items}
      value={selected}
      onValueChange={(item) => {
        onChange(item?.value ?? '')
      }}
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
        <ComboboxEmpty>No staff found.</ComboboxEmpty>
        <ComboboxList>
          {(item: AssigneeItem) => (
            <ComboboxItem key={item.value} value={item}>
              <span className="flex w-full items-center justify-between gap-2">
                <span>{item.label}</span>
                <Badge variant="outline" className="shrink-0 text-xs font-normal">
                  {item.source === 'ehr' ? 'EHR' : item.source === 'linked' ? 'Both' : 'Quiver'}
                </Badge>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
