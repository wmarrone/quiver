import { useDownloadDocument, useViewDocument } from '@/hooks/useDocuments'
import type { DocumentResponse } from '@quiver/types'
import { isViewableDocumentContentType } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'

type DocumentRowActionsProps = {
  document: DocumentResponse
  onRemove: (doc: DocumentResponse) => void
  /** Icon-only remove (host panel). Default is the "Remove" label used on list pages. */
  removeVariant?: 'text' | 'icon'
}

/**
 * View (browser-native types), download, and remove for a stored document row.
 */
export function DocumentRowActions({
  document: d,
  onRemove,
  removeVariant = 'text',
}: DocumentRowActionsProps) {
  const download = useDownloadDocument()
  const view = useViewDocument()
  const ready = d.status === 'stored' && d.deactivatedAt == null
  const canView = ready && isViewableDocumentContentType(d.contentType)

  async function onView() {
    try {
      await view(d)
    } catch {
      toast.error('Could not open document.')
    }
  }

  async function onDownload() {
    try {
      await download(d)
    } catch {
      toast.error('Could not download document.')
    }
  }

  return (
    <div className="flex justify-end gap-2">
      {isViewableDocumentContentType(d.contentType) ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!canView}
          onClick={() => void onView()}
        >
          View
        </Button>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!ready}
        onClick={() => void onDownload()}
      >
        Download
      </Button>
      {removeVariant === 'icon' ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={d.deactivatedAt != null}
          onClick={() => onRemove(d)}
          aria-label={`Remove ${d.title}`}
        >
          <Trash2 className="size-4" />
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={d.deactivatedAt != null}
          onClick={() => onRemove(d)}
        >
          Remove
        </Button>
      )}
    </div>
  )
}
