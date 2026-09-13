import { useCdrPatients } from '@/hooks/useCdrPatients'
import { CDR_LIST_DEFAULT_PAGE_SIZE, CDR_LIST_MIN_SEARCH_LENGTH } from '@quiver/types'
import type { WorkflowVerificationPolicy } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { useEffect, useState } from 'react'

export function policyNeedsSubjectPatient(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'knowledge' || policy === 'knowledge_and_otp'
}

type WorkflowSubjectPatientFieldProps = {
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

export function WorkflowSubjectPatientField({
  patientSlug,
  onPatientSlugChange,
}: WorkflowSubjectPatientFieldProps) {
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
  const selectedMissing =
    patientSlug != null && patientSlug.length > 0 && !patients.some((p) => p.slug === patientSlug)

  const orphanLabel =
    cachedLabel != null && cachedLabel.slug === patientSlug
      ? cachedLabel.label
      : 'Selected patient'

  function handlePatientChange(next: string | null) {
    if (next == null || next.length === 0) {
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
    <Field>
      <FieldLabel htmlFor="workflow-subject-patient-search">Patient search</FieldLabel>
      <Input
        id="workflow-subject-patient-search"
        placeholder="Search by name or EHR id…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <FieldLabel htmlFor="workflow-subject-patient">Subject patient</FieldLabel>
      <select
        id="workflow-subject-patient"
        className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
        value={patientSlug ?? ''}
        onChange={(e) => handlePatientChange(e.target.value.length > 0 ? e.target.value : null)}
      >
        <option value="">Select patient…</option>
        {selectedMissing ? <option value={patientSlug}>{orphanLabel}</option> : null}
        {patients.map((p) => (
          <option key={p.slug} value={p.slug}>
            {displayName(p)}
          </option>
        ))}
      </select>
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
    </Field>
  )
}
