import type { CdrSourceCaptureSummary } from '@quiver/types'
import { RawPayloadModal } from '@/components/clinicalReview/PatientDetail/RawPayloadModal'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useState } from 'react'

type RawPayloadTriggerProps = {
  title: string
  recordLabel: string
  rawPayloadAccess: 'granted' | 'denied'
  latestCapture: CdrSourceCaptureSummary | null
}

export function RawPayloadTrigger({
  title,
  recordLabel,
  rawPayloadAccess,
  latestCapture,
}: RawPayloadTriggerProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        View JSON
      </Button>
      <RawPayloadModal
        open={open}
        onOpenChange={setOpen}
        title={title}
        recordLabel={recordLabel}
        rawPayloadAccess={rawPayloadAccess}
        latestCapture={latestCapture}
      />
    </>
  )
}
