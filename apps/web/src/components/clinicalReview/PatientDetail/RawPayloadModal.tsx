import { formatDateTime } from '@/lib/format'
import type { CdrSourceCaptureSummary } from '@quiver/types'
import { JsonCodeBlock } from '@quiver/core-ui/components/json-code-block'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'

type RawPayloadModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  recordLabel: string
  /** Opaque entity slug for debugging only (not shown). */
  recordSlug?: string
  rawPayloadAccess: 'granted' | 'denied'
  latestCapture: CdrSourceCaptureSummary | null
}

export function RawPayloadModal({
  open,
  onOpenChange,
  title,
  recordLabel,
  recordSlug,
  rawPayloadAccess,
  latestCapture,
}: RawPayloadModalProps) {
  const payload = latestCapture?.rawPayload

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[min(92vh,720px)] max-w-2xl flex-col gap-0 overflow-hidden sm:max-w-3xl"
        data-slug={recordSlug ?? latestCapture?.slug}
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {recordLabel}
            {latestCapture != null ? (
              <>
                {' '}
                · {latestCapture.ehrRecordKind} · last seen{' '}
                {formatDateTime(latestCapture.lastSeenAt)}
              </>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-auto py-4">
          {rawPayloadAccess === 'denied' ? (
            <p className="text-muted-foreground text-sm">
              PHI access required to view the vendor raw payload.
            </p>
          ) : latestCapture == null ? (
            <p className="text-muted-foreground text-sm">
              No source capture linked to this record.
            </p>
          ) : payload == null ? (
            <p className="text-muted-foreground text-sm">Capture payload is empty.</p>
          ) : (
            <JsonCodeBlock value={payload} />
          )}
        </div>
        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
