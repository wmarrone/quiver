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
import { useEffect, useState } from 'react'

type BullseyePatientPickerProps = {
  patientSlug: string | null
  onPatientSlugChange: (slug: string | null) => void
}

function displayName(row: {
  displayFullName: string | null
  givenName: string | null
  familyName: string | null
  slug: string
}): string {
  if (row.displayFullName) return row.displayFullName
  const parts = [row.givenName, row.familyName].filter(Boolean)
  return parts.length > 0 ? parts.join(' ') : row.slug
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
          {(listQuery.data?.items ?? []).map((p) => (
            <SelectItem key={p.slug} value={p.slug}>
              {displayName(p)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
