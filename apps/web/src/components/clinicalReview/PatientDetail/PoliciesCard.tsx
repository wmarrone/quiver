import type { CdrPatientDetailResponse } from '@quiver/types'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

export function PoliciesCard({ data }: { data: CdrPatientDetailResponse }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Insurance policies</CardTitle>
      </CardHeader>
      <CardContent>
        {data.policies.length === 0 ? (
          <p className="text-muted-foreground text-sm">No policies on file.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Carrier</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Member id</TableHead>
                <TableHead>Effective</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.policies.map((pol) => (
                <TableRow key={pol.slug}>
                  <TableCell>{pol.carrierName ?? '—'}</TableCell>
                  <TableCell>{pol.planName ?? '—'}</TableCell>
                  <TableCell className="font-mono text-xs">{pol.memberId ?? '—'}</TableCell>
                  <TableCell className="text-xs">{pol.effectiveDate ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
