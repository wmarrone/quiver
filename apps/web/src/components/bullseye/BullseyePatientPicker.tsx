import { CursorListFooter } from '@/components/common/CursorListFooter'
import { useCdrPatients } from '@/hooks/useCdrPatients'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useEffect, useMemo, useState } from 'react'

type BullseyePatientPickerProps = {
  patientSlug: string | null
  onPatientSlugChange: (slug: string | null) => void
}

function displayName(row: {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
}): string {
  if (row.displayFullName) return row.displayFullName
  const parts = [row.givenName, row.familyName].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : '—'
}

export function BullseyePatientPicker({
  patientSlug,
  onPatientSlugChange,
}: BullseyePatientPickerProps) {
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  const listQuery = useCdrPatients({
    q: debouncedSearch.length > 0 ? debouncedSearch : undefined,
    limit: 50,
  })

  const patients = useMemo(
    () => listQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [listQuery.data],
  )

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="bullseye-patient-search">Patient search</Label>
      <Input
        id="bullseye-patient-search"
        placeholder="Search by name or EHR id…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <Select
        value={patientSlug ?? ''}
        onValueChange={(v) => onPatientSlugChange(v.length > 0 ? v : null)}
      >
        <SelectTrigger>
          <SelectValue placeholder="Select patient" />
        </SelectTrigger>
        <SelectContent>
          {patients.map((p) => (
            <SelectItem key={p.slug} value={p.slug} data-slug={p.slug}>
              {displayName(p)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CursorListFooter
        shownCount={patients.length}
        hasMore={listQuery.hasNextPage === true}
        isFetchingMore={listQuery.isFetchingNextPage}
        onLoadMore={() => void listQuery.fetchNextPage()}
        noun="patients"
      />
    </div>
  )
}
