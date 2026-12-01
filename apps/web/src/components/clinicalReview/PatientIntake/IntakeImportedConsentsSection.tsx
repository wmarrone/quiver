import {
  IMPORTED_CONSENT_LABELS,
  OPTIONAL_CONSENT_UNKNOWN_LABEL,
  REQUIRED_CONSENT_UNKNOWN_LABEL,
  isRequiredImportedConsentKey,
  type ImportedConsentRecord,
} from '@quiver/types'
import { formatDate } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

type IntakeImportedConsentsSectionProps = {
  consents: readonly ImportedConsentRecord[]
}

function decisionLabel(record: ImportedConsentRecord): string {
  if (record.status === 'agreed') return 'Agreed'
  if (record.status === 'declined') return 'Declined'
  if (record.optedOutByDefault) return OPTIONAL_CONSENT_UNKNOWN_LABEL
  return REQUIRED_CONSENT_UNKNOWN_LABEL
}

export function IntakeImportedConsentsSection({ consents }: IntakeImportedConsentsSectionProps) {
  return (
    <section className="flex flex-col gap-2" aria-label="Section V — Imported Consents">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Section V — Consents</h3>
        <Badge variant="secondary">Imported from Suno</Badge>
      </div>
      <p className="text-muted-foreground text-xs">
        Recorded in Suno and imported read-only. Not an Arrow Care e-signature.
      </p>

      {consents.length === 0 ? (
        <p className="text-muted-foreground text-sm">No imported consent records.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Consent</TableHead>
              <TableHead>Recorded choice</TableHead>
              <TableHead>Signer &amp; date</TableHead>
              <TableHead>Wording as submitted</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {consents.map((record) => {
              const required = isRequiredImportedConsentKey(record.consentKey)
              const signerParts = [
                record.signerName ?? '—',
                record.proxyRelationship != null && record.proxyRelationship.length > 0
                  ? `(${record.proxyRelationship})`
                  : null,
              ].filter((part): part is string => part != null)
              return (
                <TableRow key={record.consentKey}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">
                        {IMPORTED_CONSENT_LABELS[record.consentKey]}
                      </span>
                      <Badge variant="outline">{required ? 'Required' : 'Optional'}</Badge>
                    </div>
                    <p className="text-muted-foreground mt-1 text-xs">
                      Suno form {record.sourceFormId}
                    </p>
                  </TableCell>
                  <TableCell>{decisionLabel(record)}</TableCell>
                  <TableCell>
                    <div>{signerParts.join(' ')}</div>
                    <div className="text-muted-foreground text-xs">
                      {record.signedDate != null ? formatDate(record.signedDate) : '—'}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-md whitespace-pre-wrap text-xs">
                    {record.wordingText ?? '—'}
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
