import { useState } from 'react'
import type { QuestionnaireAttribution as QuestionnaireAttributionData } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'

const DEFAULT_MODAL_TITLE = 'Attribution & licensing'

type QuestionnaireAttributionProps = {
  attribution: QuestionnaireAttributionData | undefined
}

export function QuestionnaireAttribution({ attribution }: QuestionnaireAttributionProps) {
  const [open, setOpen] = useState(false)

  if (attribution == null) return null

  const hasFullText = attribution.fullText != null && attribution.fullText.length > 0
  const modalTitle = attribution.modalTitle ?? DEFAULT_MODAL_TITLE

  return (
    <>
      <footer className="text-muted-foreground border-t pt-4 text-xs leading-relaxed">
        <span>{attribution.shortText}</span>
        {hasFullText && (
          <>
            {' '}
            <Button
              type="button"
              variant="link"
              className="text-muted-foreground h-auto p-0 text-xs underline"
              onClick={() => setOpen(true)}
            >
              Full attribution & licensing
            </Button>
          </>
        )}
      </footer>

      {hasFullText && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{modalTitle}</DialogTitle>
              <DialogDescription className="sr-only">
                Full attribution and licensing information for this questionnaire.
              </DialogDescription>
            </DialogHeader>
            <div className="text-foreground whitespace-pre-wrap text-sm leading-relaxed">
              {attribution.fullText}
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
