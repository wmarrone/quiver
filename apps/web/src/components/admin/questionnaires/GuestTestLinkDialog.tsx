import type { WorkflowDeliveryApp } from '@quiver/types'
import { CopyableField } from '@/components/common/CopyableField'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'

const GUEST_APP_LABEL: Record<WorkflowDeliveryApp, string> = {
  care: 'Arrow Care',
  apex: 'Arrow Apex',
}

type GuestTestLinkDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  guestApp: WorkflowDeliveryApp
  assignmentSlug: string
  devLinkUrl?: string
}

export function GuestTestLinkDialog({
  open,
  onOpenChange,
  guestApp,
  assignmentSlug,
  devLinkUrl,
}: GuestTestLinkDialogProps) {
  const appLabel = GUEST_APP_LABEL[guestApp]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Guest test link ready</DialogTitle>
          <DialogDescription>
            Open in {appLabel} to exercise this questionnaire as a respondent would. Responses are
            flagged as test data.
          </DialogDescription>
        </DialogHeader>

        {devLinkUrl != null ? (
          <CopyableField id="guest-test-link" label="Magic link" value={devLinkUrl} />
        ) : (
          <p className="text-muted-foreground text-sm">
            Test assignment <span className="font-mono">{assignmentSlug}</span> was created. A magic
            link URL is not returned in this environment — use dev or test deployment to generate
            one.
          </p>
        )}

        <DialogFooter showCloseButton>
          {devLinkUrl != null && (
            <Button
              type="button"
              onClick={() => window.open(devLinkUrl, '_blank', 'noopener,noreferrer')}
            >
              Open in new tab
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
