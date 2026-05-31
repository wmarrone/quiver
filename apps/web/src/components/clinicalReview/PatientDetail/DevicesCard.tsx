import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import type { CdrPatientDetailResponse } from '@quiver/types'
import { EAR_SIDE_BY_CODE } from '@quiver/types'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

function formatDateTime(iso: string | null): string {
  if (iso == null) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString()
}

function formatEar(code: number | null): string {
  if (code == null) return '—'
  return EAR_SIDE_BY_CODE.get(code)?.name ?? String(code)
}

export function DevicesCard({ data }: { data: CdrPatientDetailResponse }) {
  const canPhi = data.rawPayloadAccess === 'granted'

  return (
    <Card>
      <CardHeader>
        <CardTitle>Devices</CardTitle>
      </CardHeader>
      <CardContent>
        {data.devices.length === 0 ? (
          <p className="text-muted-foreground text-sm">No hearing devices on file.</p>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Observed</TableHead>
                  <TableHead>Model</TableHead>
                  <TableHead>Serial</TableHead>
                  <TableHead>Ear</TableHead>
                  <TableHead className="w-[7rem] text-right">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.devices.map((device) => (
                  <TableRow key={device.slug}>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatDateTime(device.observedAt)}
                    </TableCell>
                    <TableCell className="text-sm">
                      {canPhi ? (
                        (device.model ?? '—')
                      ) : (
                        <span className="text-muted-foreground text-xs">Restricted</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">
                      {canPhi ? (
                        (device.serialNumber ?? '—')
                      ) : (
                        <span className="text-muted-foreground text-xs">Restricted</span>
                      )}
                    </TableCell>
                    <TableCell className="text-sm">{formatEar(device.ear)}</TableCell>
                    <TableCell className="text-right">
                      <RawPayloadTrigger
                        title="Device raw payload"
                        recordLabel={`Device ${device.slug}`}
                        rawPayloadAccess={data.rawPayloadAccess}
                        latestCapture={device.latestCapture}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {data.devices.length >= 50 ? (
              <p className="text-muted-foreground mt-3 text-xs">Showing 50 most recent devices.</p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
