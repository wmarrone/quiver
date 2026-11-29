import { formatDate, formatDateTime } from '@/lib/format'
import type {
  NoahPatientRecordField,
  NoahPatientRecordNotDisplayedReason,
  NoahPatientRecordValue,
} from '@quiver/types'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'

function notDisplayedText(reason: NoahPatientRecordNotDisplayedReason): string {
  switch (reason) {
    case 'unsupported_shape':
      return 'Not displayed. The stored value is not in a form Quiver shows.'
    case 'too_long':
      return 'Not displayed. The stored value is too long.'
    case 'chart_not_kept':
      return 'Not displayed. The Noah chart was not kept on capture.'
    case 'not_received':
      return 'Not displayed. Noah ES does not send this field with the patient.'
  }
}

function RecordValue({ value }: { value: NoahPatientRecordValue }) {
  switch (value.kind) {
    case 'text':
      return (
        <>
          <span className="whitespace-pre-wrap">{value.text}</span>
          {value.shortened === true ? (
            <span className="text-muted-foreground ml-1 text-xs">(shortened)</span>
          ) : null}
        </>
      )
    case 'date':
      return <>{formatDate(value.date)}</>
    case 'datetime':
      return <>{formatDateTime(value.at)}</>
    case 'boolean':
      return <>{value.value ? 'Yes' : 'No'}</>
    case 'enum':
      return <>{value.text}</>
    case 'not_recorded':
      return <span className="text-muted-foreground">Not recorded</span>
    case 'not_displayed':
      return <span className="text-muted-foreground">{notDisplayedText(value.reason)}</span>
  }
}

/** The Noah patient fields Quiver shows. Renders only what the server listed. */
export function NoahPatientRecordCard({ record }: { record: NoahPatientRecordField[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Noah patient record</CardTitle>
      </CardHeader>
      <CardContent>
        {record.length === 0 ? (
          <p className="text-muted-foreground text-sm">No Noah patient fields to show.</p>
        ) : (
          <dl className="grid gap-2 sm:grid-cols-2">
            {record.map((entry) => (
              <div key={entry.field}>
                <dt className="text-muted-foreground text-xs">{entry.label}</dt>
                <dd className="text-sm">
                  <RecordValue value={entry.value} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}
