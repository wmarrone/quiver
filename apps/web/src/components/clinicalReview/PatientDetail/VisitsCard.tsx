import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import type { CdrPatientDetailResponse } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Popover, PopoverContent, PopoverTrigger } from '@quiver/core-ui/components/ui/popover'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || seconds <= 0) return '—'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const rem = minutes % 60
  return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`
}

function formatDateTime(iso: string | null): string {
  if (iso == null) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString()
}

export function VisitsCard({ data }: { data: CdrPatientDetailResponse }) {
  const canPhi = data.rawPayloadAccess === 'granted'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Visits</CardTitle>
      </CardHeader>
      <CardContent>
        {data.visits.length === 0 ? (
          <p className="text-muted-foreground text-sm">No visits on file.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Scheduled</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Notes</TableHead>
                  <TableHead className="w-[7rem] text-right">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.visits.map((visit) => (
                  <TableRow key={visit.slug}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDateTime(visit.scheduledAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {visit.appointmentType?.color != null ? (
                          <span
                            className="inline-block size-3 shrink-0 rounded-full border"
                            style={{ backgroundColor: visit.appointmentType.color }}
                            aria-hidden
                          />
                        ) : null}
                        <span className="text-sm">
                          {visit.appointmentType?.name ?? visit.ehrAppointmentTypeId ?? '—'}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {visit.status != null ? <Badge variant="outline">{visit.status}</Badge> : '—'}
                    </TableCell>
                    <TableCell className="text-sm">{visit.location?.name ?? '—'}</TableCell>
                    <TableCell className="text-sm">{visit.provider?.fullName ?? '—'}</TableCell>
                    <TableCell className="text-xs">
                      {formatDuration(visit.appointmentType?.defaultDurationSeconds)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {canPhi && visit.notes != null && visit.notes.length > 0 ? (
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="link" className="h-auto p-0 text-xs">
                              View notes
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="max-w-sm whitespace-pre-wrap text-sm">
                            {visit.notes}
                          </PopoverContent>
                        </Popover>
                      ) : canPhi ? (
                        '—'
                      ) : (
                        <span className="text-muted-foreground text-xs">Restricted</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <RawPayloadTrigger
                        title="Visit raw payload"
                        recordLabel={
                          visit.appointmentType?.name ?? visit.ehrAppointmentTypeId ?? 'Visit'
                        }
                        recordSlug={visit.slug}
                        rawPayloadAccess={data.rawPayloadAccess}
                        latestCapture={visit.latestCapture}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.visits.length >= 50 ? (
              <p className="text-muted-foreground mt-3 text-xs">Showing 50 most recent visits.</p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
