import type { CdrPatientDetailResponse } from '@quiver/types'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
import { Button } from '@quiver/core-ui/components/ui/button'
import { ChevronDown } from 'lucide-react'

export function RawPayloadViewer({ data }: { data: CdrPatientDetailResponse }) {
  if (data.rawPayloadAccess === 'denied') {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Raw payload</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground text-sm">
            PHI access required to view the vendor raw payload.
          </p>
        </CardContent>
      </Card>
    )
  }

  const payload = data.latestCapture?.rawPayload

  return (
    <Card>
      <CardHeader>
        <CardTitle>Raw payload</CardTitle>
      </CardHeader>
      <CardContent>
        {payload == null ? (
          <p className="text-muted-foreground text-sm">No capture payload available.</p>
        ) : (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="outline" size="sm" className="group mb-2">
                Show JSON
                <ChevronDown className="ml-2 size-4 transition-transform group-data-[state=open]:rotate-180" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <pre className="bg-muted max-h-96 overflow-auto rounded-md p-3 text-xs">
                {JSON.stringify(payload, null, 2)}
              </pre>
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  )
}
