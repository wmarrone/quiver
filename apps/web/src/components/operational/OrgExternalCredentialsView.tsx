import { EmptyState } from '@/components/common/EmptyState'
import { AddExternalCredentialDialog } from '@/components/operational/AddExternalCredentialDialog'
import {
  ExternalCredentialRowActions,
  formatWhen,
} from '@/components/operational/ExternalCredentialRowActions'
import { useOrgExternalCredentials } from '@/hooks/useExternalCredentials'
import type { ExternalCredentialResponse } from '@quiver/types'
import { EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { KeyRound } from 'lucide-react'
import { useMemo, useState } from 'react'

export function OrgExternalCredentialsView() {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const listQuery = useOrgExternalCredentials({
    includeDeactivated: showDeactivated,
  })

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

  const columns = useMemo((): ColumnDef<ExternalCredentialResponse>[] => {
    return [
      {
        id: 'label',
        accessorKey: 'label',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Label" />,
        cell: ({ row }) => {
          const c = row.original
          const deactivated = c.deactivatedAt != null
          return (
            <div>
              <div className="flex items-center gap-2 font-medium">
                {c.label}
                {deactivated ? <Badge variant="secondary">Deactivated</Badge> : null}
              </div>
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
            </div>
          )
        },
        meta: { label: 'Label' },
      },
      {
        id: 'username',
        accessorFn: (c) => c.username ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Username" />,
        cell: ({ row }) => (
          <span className="text-sm">{row.original.username ?? '—'}</span>
        ),
        meta: { label: 'Username' },
      },
      {
        id: 'preview',
        accessorFn: (c) => c.passwordRotatedAt ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Preview" />,
        cell: ({ row }) => {
          const c = row.original
          return (
            <div>
              <Badge variant="secondary" className="font-mono">
                {c.passwordPreview}
              </Badge>
              <div className="text-muted-foreground mt-1 text-xs">
                Rotated {formatWhen(c.passwordRotatedAt)}
              </div>
            </div>
          )
        },
        meta: { label: 'Preview' },
      },
      {
        id: 'host',
        accessorFn: (c) =>
          `${c.hostLabel} ${EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(c.hostType)?.name ?? c.hostType}`,
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Associated with" />
        ),
        cell: ({ row }) => {
          const c = row.original
          return (
            <div>
              <div className="text-sm">{c.hostLabel}</div>
              <div className="text-muted-foreground text-xs">
                {EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(c.hostType)?.name ?? c.hostType}
              </div>
            </div>
          )
        },
        meta: { label: 'Associated with' },
      },
      {
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <ExternalCredentialRowActions credential={row.original} />
          </div>
        ),
        meta: { label: 'Actions' },
      },
    ]
  }, [])

  const toolbar = (
    <div className="flex items-center gap-2">
      <Switch
        id="show-deactivated-creds"
        checked={showDeactivated}
        onCheckedChange={setShowDeactivated}
      />
      <Label htmlFor="show-deactivated-creds" className="cursor-pointer text-sm font-normal">
        Show deactivated
      </Label>
    </div>
  )

  const toolbarEnd = (
    <Button type="button" onClick={() => setAddOpen(true)}>
      Add credential
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => String(r.id)}
        accessibleName="External credentials"
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        isLoading={listQuery.isLoading}
        searchPlaceholder="Search credentials…"
        initialSorting={[{ id: 'label', desc: false }]}
        emptyState={
          listQuery.isError ? (
            <p className="text-destructive text-sm" role="alert">
              Failed to load external credentials.
            </p>
          ) : (
            <EmptyState
              icon={KeyRound}
              title="No external credentials yet"
              description="Add portal logins here or from a vendor, location, equipment, contract, license, or practice profile."
            />
          )
        }
      />

      <AddExternalCredentialDialog open={addOpen} onOpenChange={setAddOpen} />
    </div>
  )
}
