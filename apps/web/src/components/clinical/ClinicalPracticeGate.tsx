import { useClinicalPractice } from '@/hooks/clinicalPracticeContext'
import { isCustomerClinicalPath } from '@/lib/clinicalRoutes'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { Building2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

const UNSET = '__unset__'

/**
 * Practice control + empty gate for customer Clinical Review / Bullseye on a
 * Network (or other non-practice) hat. Operator `/admin/orgs/:slug` is unchanged.
 */
export function ClinicalPracticeGate({ children }: { children: ReactNode }) {
  const location = useLocation()
  const clinical = useClinicalPractice()

  if (!isCustomerClinicalPath(location.pathname)) {
    return <>{children}</>
  }

  // Practice hat: do not wait for ops-scope (would flash a skeleton on /bullseye).
  if (clinical.hatKnown && !clinical.needsPracticeGate) {
    return <>{children}</>
  }

  // Wait until hat + ops-scope are known before mounting PHI UI (avoids Network-hat fetches).
  if (!clinical.hatKnown || clinical.practicesLoading) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <ClinicalPracticeControl />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (!clinical.needsPracticeGate) {
    return <>{children}</>
  }

  if (clinical.practicesError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <QueryError
          message="Couldn't load your practices. Try again."
          onRetry={clinical.retryPractices}
        />
      </div>
    )
  }

  if (clinical.requestedPracticeUnavailable) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <EmptyState
          icon={Building2}
          title="Practice unavailable"
          description="That practice isn't available to you. Ask your manager."
        />
      </div>
    )
  }

  const control = <ClinicalPracticeControl />

  if (clinical.practices.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {control}
        <EmptyState
          icon={Building2}
          title="No practices in your portfolio"
          description="Link a practice under this network before reviewing clinical data."
        />
      </div>
    )
  }

  if (clinical.practiceSlug == null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {control}
        <EmptyState
          icon={Building2}
          title="Select a practice"
          description="Select a practice to review clinical data."
        />
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {control}
      {children}
    </div>
  )
}

function ClinicalPracticeControl() {
  const clinical = useClinicalPractice()
  const practices = clinical.practices
  const single = practices.length === 1 ? practices[0]! : null

  if (clinical.practicesLoading) {
    return (
      <Field className="max-w-md">
        <FieldLabel>Practice</FieldLabel>
        <Input disabled value="Loading…" readOnly />
      </Field>
    )
  }

  if (practices.length === 0) {
    return (
      <Field className="max-w-md">
        <FieldLabel>Practice</FieldLabel>
        <p className="text-muted-foreground text-sm" role="status">
          No practices available.
        </p>
      </Field>
    )
  }

  if (single != null) {
    return (
      <Field className="max-w-md">
        <FieldLabel>Practice</FieldLabel>
        <Input
          readOnly
          value={formatOrgNameWithEhrBinding(single)}
          disabled
          aria-label={`Practice: ${formatOrgNameWithEhrBinding(single)}`}
        />
      </Field>
    )
  }

  return (
    <Field className="max-w-md">
      <FieldLabel>Practice</FieldLabel>
      <Select
        value={clinical.practiceSlug ?? UNSET}
        onValueChange={(v) => {
          if (v === UNSET) clinical.setPracticeSlug(null)
          else clinical.setPracticeSlug(v)
        }}
      >
        <FieldSelectTrigger aria-label="Practice">
          <SelectValue placeholder="Select a practice…" />
        </FieldSelectTrigger>
        <SelectContent>
          <SelectItem value={UNSET} disabled>
            Select a practice…
          </SelectItem>
          {practices.map((p) => (
            <SelectItem key={p.orgSlug} value={p.orgSlug}>
              {formatOrgNameWithEhrBinding(p)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}
