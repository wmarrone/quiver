import type { CdrSourceCaptureSummary } from '@quiver/types'
import { RawPayloadModal } from '@/components/clinicalReview/PatientDetail/RawPayloadModal'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useState } from 'react'

type RawPayloadTriggerProps = {
  title: string
  recordLabel: string
  /** Opaque entity slug for debugging only (not shown). */
  recordSlug?: string
  rawPayloadAccess: 'granted' | 'denied'
  latestCapture: CdrSourceCaptureSummary | null
}

export function RawPayloadTrigger({
  title,
  recordLabel,
  recordSlug,
  rawPayloadAccess,
  latestCapture,
}: RawPayloadTriggerProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-slug={recordSlug}>
        View JSON
      </Button>
      <RawPayloadModal
        open={open}
        onOpenChange={setOpen}
        title={title}
        recordLabel={recordLabel}
        recordSlug={recordSlug}
        rawPayloadAccess={rawPayloadAccess}
        latestCapture={latestCapture}
      />
    </>
  )
}
