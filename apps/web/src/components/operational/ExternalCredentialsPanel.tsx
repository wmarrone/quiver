import { ExternalCredentialForm } from '@/components/operational/ExternalCredentialForm'
import {
  ExternalCredentialRowActions,
  formatWhen,
} from '@/components/operational/ExternalCredentialRowActions'
import { credentialTypeName } from '@/components/operational/catalogTypeName'
import {
  useExternalCredentialsForHost,
  useLinkedExternalCredentials,
} from '@/hooks/useExternalCredentials'
import type { ExternalCredentialHostTypeKey, ExternalCredentialResponse } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@quiver/core-ui/components/ui/sheet'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'

type ExternalCredentialsPanelProps = {
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
  hostLabel: string
  inline?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

type PanelRow = {
  credential: ExternalCredentialResponse
  relation: 'hosted' | 'linked'
}

function CredentialsListBody({
  hostType,
  hostSlug,
}: {
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
}) {
  const isContractHost = hostType === 'vendor_contract'
  const [showDeactivated, setShowDeactivated] = useState(false)
  const listQuery = useExternalCredentialsForHost(hostType, hostSlug, {
    includeDeactivated: showDeactivated,
  })
  const linkedQuery = useLinkedExternalCredentials(hostSlug, {
    includeDeactivated: showDeactivated,
    enabled: isContractHost,
  })

  const [createOpen, setCreateOpen] = useState(false)

  const rows = useMemo((): PanelRow[] => {
    const hosted: PanelRow[] = (listQuery.data ?? []).map((credential) => ({
      credential,
      relation: 'hosted',
    }))
    if (!isContractHost) return hosted
    const seen = new Set(hosted.map((r) => r.credential.slug))
    const linked: PanelRow[] = (linkedQuery.data ?? [])
      .filter((c) => !seen.has(c.slug))
      .map((credential) => ({ credential, relation: 'linked' }))
    return [...hosted, ...linked]
  }, [listQuery.data, linkedQuery.data, isContractHost])

  if (listQuery.isLoading || (isContractHost && linkedQuery.isLoading)) {
    return <Skeleton className="h-32 w-full" />
  }

  if (listQuery.isError || (isContractHost && linkedQuery.isError)) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load external credentials.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Switch
            id="ec-show-deactivated"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label htmlFor="ec-show-deactivated" className="text-sm font-normal">
            Show deactivated
          </Label>
        </div>
        <Button type="button" size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 size-4" />
          Add credential
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">No external credentials yet.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Label</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Username</TableHead>
              <TableHead>Preview</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ credential: c, relation }) => {
              const deactivated = c.deactivatedAt != null
              const typeDisplay = credentialTypeName(c.credentialType, c.credentialTypeUnknown)
              return (
                <TableRow key={c.slug}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-1.5 font-medium">
                      {c.label}
                      {deactivated ? <Badge variant="secondary">Deactivated</Badge> : null}
                      {isContractHost ? (
                        <Badge variant={relation === 'hosted' ? 'outline' : 'secondary'}>
                          {relation === 'hosted' ? 'Hosted on contract' : 'Linked to contract'}
                        </Badge>
                      ) : null}
                    </div>
                    {isContractHost && relation === 'linked' ? (
                      <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                        <span>{c.hostLabel}</span>
                        {c.linkedContract?.visible === true && c.linkedContract.needsRelink ? (
                          <Badge variant="destructive">
                            No longer covers this location, needs relink
                          </Badge>
                        ) : null}
                      </div>
                    ) : null}
                    {c.portalUrl != null ? (
                      <a
                        href={c.portalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-muted-foreground text-xs underline"
                      >
                        Portal
                      </a>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">{typeDisplay}</TableCell>
                  <TableCell className="text-sm">{c.username ?? '—'}</TableCell>
                  <TableCell>
                    <Badge variant="secondary" className="font-mono">
                      {c.passwordPreview}
                    </Badge>
                    <div className="text-muted-foreground mt-1 text-xs">
                      Rotated {formatWhen(c.passwordRotatedAt)}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <ExternalCredentialRowActions credential={c} />
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      )}

      <ExternalCredentialForm
        open={createOpen}
        onOpenChange={setCreateOpen}
        hostType={hostType}
        hostSlug={hostSlug}
        credential={null}
      />
    </div>
  )
}

/**
 * Per-host external credential management. Use `inline` on profile pages; otherwise a sheet.
 */
export function ExternalCredentialsPanel({
  hostType,
  hostSlug,
  hostLabel,
  inline = false,
  open = false,
  onOpenChange,
}: ExternalCredentialsPanelProps) {
  const descriptionText =
    hostType === 'vendor_contract'
      ? `Credentials hosted on or linked to ${hostLabel}.`
      : `Portal logins for ${hostLabel}.`

  if (inline) {
    return (
      <div className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">External credentials</h2>
          <p className="text-muted-foreground text-sm">
            {descriptionText} Passwords are stored encrypted in the database.
          </p>
        </div>
        <CredentialsListBody hostType={hostType} hostSlug={hostSlug} />
      </div>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <SheetHeader className="border-border shrink-0 space-y-1 border-b px-6 pb-4 pr-14 pt-6">
          <SheetTitle>External credentials</SheetTitle>
          <SheetDescription>{descriptionText}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
          {open ? <CredentialsListBody hostType={hostType} hostSlug={hostSlug} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
