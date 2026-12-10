import type { ImportedConsentRecord } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { formatDate } from '@/lib/format'
import { evaluateWorkspaceConsents } from './evaluateWorkspaceConsents'

export interface IntakeConsentsBlockProps {
  consents: readonly ImportedConsentRecord[]
}

/**
 * Arrow Care Intake step consent summary (QVR-222 AC 5, Bob #4, Bob #9).
 * Renders every required and optional consent key using shipped Suno labels and
 * flags missing required consents without mutating QVR-45 `IntakeImportedConsentsSection`.
 */
export function IntakeConsentsBlock({ consents }: IntakeConsentsBlockProps) {
  const { rows, hasMissingRequired } = evaluateWorkspaceConsents(consents)

  return (
    <section className="flex flex-col gap-2" aria-label="Consents" data-testid="intake-consents">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Consents</h3>
        <Badge variant="secondary">Imported from Suno</Badge>
      </div>

      {hasMissingRequired ? (
        <p
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
          role="status"
          data-testid="intake-missing-required-consent-warning"
        >
          Required consent not on file
        </p>
      ) : null}

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Consent</TableHead>
            <TableHead>Recorded choice</TableHead>
            <TableHead>Signer &amp; date</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const signerParts = [
              row.signerName ?? '—',
              row.proxyRelationship != null && row.proxyRelationship.length > 0
                ? `(${row.proxyRelationship})`
                : null,
            ].filter((part): part is string => part != null)
            return (
              <TableRow key={row.consentKey}>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{row.label}</span>
                    <Badge variant="outline">{row.required ? 'Required' : 'Optional'}</Badge>
                  </div>
                </TableCell>
                <TableCell>{row.displayStatus}</TableCell>
                <TableCell>
                  <div>{signerParts.join(' ')}</div>
                  <div className="text-muted-foreground text-xs">
                    {row.signedDate != null ? formatDate(row.signedDate) : '—'}
                  </div>
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </section>
  )
}
