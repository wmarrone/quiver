import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { ApiError } from '@quiver/api-client'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { useState } from 'react'

type CoworkSkillDownloadModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Entity label for copy, e.g. "locations". */
  entityLabel: string
  templateEntity: 'locations' | 'equipment'
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function CoworkSkillDownloadModal({
  open,
  onOpenChange,
  entityLabel,
  templateEntity,
}: CoworkSkillDownloadModalProps) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const [downloading, setDownloading] = useState<'skill' | 'template' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const downloadTemplate = async () => {
    setDownloading('template')
    setError(null)
    try {
      const { blob, filename } = await client.operationalImport.downloadTemplate(
        templateEntity,
        xOrgContext,
      )
      triggerBlobDownload(blob, filename)
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.detail ?? e.title ?? 'Template download failed')
      } else {
        setError('Template download failed')
      }
    } finally {
      setDownloading(null)
    }
  }

  const downloadSkill = async () => {
    setDownloading('skill')
    setError(null)
    try {
      const { blob, filename } = await client.operationalImport.downloadCoworkSkill(xOrgContext)
      triggerBlobDownload(blob, filename)
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.detail ?? e.title ?? 'Download failed')
      } else {
        setError('Download failed')
      }
    } finally {
      setDownloading(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cowork skill</DialogTitle>
          <DialogDescription>
            Install the Quiver IWMS import skill in Claude Cowork so it can prepare a spreadsheet
            for {entityLabel} paste-import. Then download the official TSV template if you prefer to
            fill rows manually.
          </DialogDescription>
        </DialogHeader>

        <ol className="text-muted-foreground list-decimal space-y-2 pl-5 text-sm">
          <li>Download the skill package below.</li>
          <li>
            In Claude Cowork, use <span className="text-foreground font-medium">Save skill</span> on
            that file — it installs under{' '}
            <span className="text-foreground font-medium">Settings → Capabilities</span>{' '}
            (account-level: available in every project).
          </li>
          <li>Ask Cowork to draft an IWMS {entityLabel} import sheet, then paste it here.</li>
        </ol>

        {error != null ? (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : null}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:justify-between">
          <Button
            type="button"
            variant="outline"
            onClick={() => void downloadTemplate()}
            disabled={downloading != null}
          >
            {downloading === 'template' ? 'Downloading…' : 'Download TSV template'}
          </Button>
          <Button
            type="button"
            onClick={() => void downloadSkill()}
            disabled={downloading != null}
          >
            {downloading === 'skill' ? 'Downloading…' : 'Download Cowork skill'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
