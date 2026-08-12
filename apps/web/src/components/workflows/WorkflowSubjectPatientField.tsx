import { CursorListFooter } from '@/components/common/CursorListFooter'
import { useCdrPatients } from '@/hooks/useCdrPatients'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import type { WorkflowVerificationPolicy } from '@quiver/types'
import { useEffect, useMemo, useState } from 'react'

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
  const selectedMissing =
    patientSlug != null && patientSlug.length > 0 && !patients.some((p) => p.slug === patientSlug)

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
        onChange={(e) => onPatientSlugChange(e.target.value.length > 0 ? e.target.value : null)}
      >
        <option value="">Select patient…</option>
        {selectedMissing ? <option value={patientSlug}>{patientSlug}</option> : null}
        {patients.map((p) => (
          <option key={p.slug} value={p.slug}>
            {displayName(p)}
          </option>
        ))}
      </select>
      <CursorListFooter
        shownCount={patients.length}
        hasMore={listQuery.hasNextPage === true}
        isFetchingMore={listQuery.isFetchingNextPage}
        onLoadMore={() => void listQuery.fetchNextPage()}
        noun="patients"
      />
    </Field>
  )
}
