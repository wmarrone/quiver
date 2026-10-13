import { useCdrPatients } from '@/hooks/useCdrPatients'
import { CDR_LIST_DEFAULT_PAGE_SIZE, CDR_LIST_MIN_SEARCH_LENGTH } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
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
  const [page, setPage] = useState(1)
  const [cachedLabel, setCachedLabel] = useState<{ slug: string; label: string } | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(t)
  }, [search])

  useEffect(() => {
    setPage(1)
  }, [debouncedSearch])

  const q = debouncedSearch.length >= CDR_LIST_MIN_SEARCH_LENGTH ? debouncedSearch : undefined
  const listQuery = useCdrPatients({
    q,
    page,
    limit: CDR_LIST_DEFAULT_PAGE_SIZE,
  })

  const patients = listQuery.data?.items ?? []
  const total = listQuery.data?.total ?? 0
  const pageCount = Math.max(1, Math.ceil(total / CDR_LIST_DEFAULT_PAGE_SIZE))
  const selectedInPage = patients.find((p) => p.slug === patientSlug) ?? null
  const selectedMissing = patientSlug != null && patientSlug.length > 0 && selectedInPage == null

  useEffect(() => {
    if (patientSlug == null) return
    const match = patients.find((p) => p.slug === patientSlug)
    if (match == null) return
    const label = displayName(match)
    setCachedLabel((prev) =>
      prev != null && prev.slug === patientSlug && prev.label === label
        ? prev
        : { slug: patientSlug, label },
    )
  }, [patientSlug, patients])

  const orphanLabel =
    cachedLabel != null && cachedLabel.slug === patientSlug ? cachedLabel.label : 'Selected patient'
  const triggerLabel =
    selectedInPage != null
      ? displayName(selectedInPage)
      : patientSlug != null && patientSlug.length > 0
        ? orphanLabel
        : null

  function handlePatientChange(next: string) {
    if (next.length === 0) {
      setCachedLabel(null)
      onPatientSlugChange(null)
      return
    }
    const match = patients.find((p) => p.slug === next)
    if (match != null) {
      setCachedLabel({ slug: next, label: displayName(match) })
    }
    onPatientSlugChange(next)
  }

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="bullseye-patient-search">Patient search</Label>
      <Input
        id="bullseye-patient-search"
        placeholder="Search by name or EHR id…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <Select value={patientSlug ?? ''} onValueChange={handlePatientChange}>
        <SelectTrigger aria-label="Select patient" className="w-full">
          <SelectValue placeholder="Select patient">{triggerLabel ?? undefined}</SelectValue>
        </SelectTrigger>
        <SelectContent
          position="popper"
          align="start"
          className="w-(--radix-select-trigger-width) max-h-72"
        >
          {selectedMissing && patientSlug != null ? (
            <SelectItem value={patientSlug} data-slug={patientSlug}>
              {orphanLabel}
            </SelectItem>
          ) : null}
          {patients.map((p) => (
            <SelectItem key={p.slug} value={p.slug} data-slug={p.slug}>
              {displayName(p)}
            </SelectItem>
          ))}
          {patients.length === 0 && !selectedMissing ? (
            <div className="text-muted-foreground px-2 py-1.5 text-sm">
              {listQuery.isError
                ? 'Could not load patients.'
                : listQuery.isFetching
                  ? 'Searching…'
                  : 'No patients found.'}
            </div>
          ) : null}
        </SelectContent>
      </Select>
      {total > CDR_LIST_DEFAULT_PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-muted-foreground text-xs">
            Page {page} of {pageCount}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1 || listQuery.isFetching}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= pageCount || listQuery.isFetching}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
