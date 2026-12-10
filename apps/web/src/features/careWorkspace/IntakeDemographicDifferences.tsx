import type {
  IntakeDemographicDiscrepancyConceptKey,
  IntakeDiscrepancy,
  IntakeDiscrepancyRecordValues,
} from '@quiver/types'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

const DEMOGRAPHIC_LABELS: Record<IntakeDemographicDiscrepancyConceptKey, string> = {
  full_name: 'Full name',
  preferred_name: 'Preferred name',
  dob: 'Date of birth',
  'phone.number': 'Phone',
  email: 'Email',
  address: 'Address',
}

function isDemographicConceptKey(key: string): key is IntakeDemographicDiscrepancyConceptKey {
  return Object.prototype.hasOwnProperty.call(DEMOGRAPHIC_LABELS, key)
}

function formatIntakeAnswer(value: unknown): string {
  if (typeof value === 'string' && value.trim().length > 0) return value.trim()
  return 'Not provided on intake'
}

export interface IntakeDemographicDifferencesProps {
  discrepanciesChecked: boolean
  discrepancies: readonly IntakeDiscrepancy[]
  answers: Record<string, unknown>
  recordValues: IntakeDiscrepancyRecordValues | undefined
}

/**
 * Read-only demographic differences between the patient's latest intake and the
 * live Suno patient record (QVR-222 AC 2, AC 11). Never edits or writes back to Suno.
 */
export function IntakeDemographicDifferences({
  discrepanciesChecked,
  discrepancies,
  answers,
  recordValues,
}: IntakeDemographicDifferencesProps) {
  const rows = discrepancies.filter((d) => isDemographicConceptKey(d.conceptKey))

  return (
    <section
      className="flex flex-col gap-2"
      aria-label="Demographic differences"
      data-testid="intake-demographic-differences"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Demographic differences from Suno</h3>
        <span className="text-muted-foreground text-xs">
          Read-only · Update demographics in Suno
        </span>
      </div>

      {!discrepanciesChecked ? (
        <p className="text-muted-foreground text-sm" data-testid="intake-differences-unchecked">
          Demographic differences are checked only for the patient&apos;s latest intake submission.
        </p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm" data-testid="intake-differences-none">
          No demographic differences from the Suno record.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Field</TableHead>
              <TableHead>Intake answer</TableHead>
              <TableHead>Suno record</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((item) => {
              const key = item.conceptKey as IntakeDemographicDiscrepancyConceptKey
              const recordVal = recordValues?.[key]
              return (
                <TableRow key={key}>
                  <TableCell className="font-medium">{DEMOGRAPHIC_LABELS[key]}</TableCell>
                  <TableCell>{formatIntakeAnswer(answers[key])}</TableCell>
                  <TableCell>
                    {recordVal != null && recordVal.length > 0 ? recordVal : 'Not on file in Suno'}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}
    </section>
  )
}
