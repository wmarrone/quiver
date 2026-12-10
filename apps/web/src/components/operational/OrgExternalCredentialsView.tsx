import { EmptyState } from '@/components/common/EmptyState'
import { AddExternalCredentialDialog } from '@/components/operational/AddExternalCredentialDialog'
import {
  ExternalCredentialRowActions,
  formatWhen,
} from '@/components/operational/ExternalCredentialRowActions'
import { credentialTypeName } from '@/components/operational/catalogTypeName'
import { describeLinkedContract } from '@/components/operational/linkedContractOptions'
import { useOrgExternalCredentials } from '@/hooks/useExternalCredentials'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import type { CredentialTypeKey, ExternalCredentialResponse } from '@quiver/types'
import { CREDENTIAL_TYPES, EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { KeyRound } from 'lucide-react'
import { useMemo, useState } from 'react'

const ALL_TYPES = '__all__'

export function OrgExternalCredentialsView() {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [typeFilter, setTypeFilter] = useState<string>(ALL_TYPES)
  const [addOpen, setAddOpen] = useState(false)

  const listQuery = useOrgExternalCredentials({
    includeDeactivated: showDeactivated,
    ...(typeFilter !== ALL_TYPES ? { credentialType: typeFilter as CredentialTypeKey } : {}),
  })

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])
  const hasVisibleLinkedContract = useMemo(
    () => rows.some((r) => r.linkedContract?.visible === true),
    [rows],
  )
  const contractsQuery = useVendorContractsList(
    { includeDeactivated: true },
    { enabled: hasVisibleLinkedContract },
  )
  const contractsBySlug = useMemo(
    () => new Map((contractsQuery.data ?? []).map((c) => [c.slug, c])),
    [contractsQuery.data],
  )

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
        id: 'credentialType',
        accessorFn: (c) => credentialTypeName(c.credentialType, c.credentialTypeUnknown),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
        cell: ({ row }) => {
          const name = credentialTypeName(
            row.original.credentialType,
            row.original.credentialTypeUnknown,
          )
          return <span className="text-sm">{name}</span>
        },
        meta: { label: 'Type' },
      },
      {
        id: 'username',
        accessorFn: (c) => c.username ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Username" />,
        cell: ({ row }) => <span className="text-sm">{row.original.username ?? '—'}</span>,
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
        header: ({ column }) => <DataTableColumnHeader column={column} title="Associated with" />,
        cell: ({ row }) => {
          const c = row.original
          const linkedDisplay = describeLinkedContract(c.linkedContract, contractsBySlug)
          return (
            <div className="space-y-1">
              <div className="text-sm">{c.hostLabel}</div>
              <div className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs">
                <span>
                  {EXTERNAL_CREDENTIAL_HOST_TYPE_BY_KEY.get(c.hostType)?.name ?? c.hostType}
                </span>
                {c.hostType === 'vendor_contract' ? (
                  <Badge variant="outline">Hosted on contract</Badge>
                ) : null}
              </div>
              {linkedDisplay != null ? (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="secondary">Linked to contract</Badge>
                  <span className="text-muted-foreground">{linkedDisplay.label}</span>
                  {linkedDisplay.active === false ? (
                    <Badge variant="outline">Inactive contract</Badge>
                  ) : null}
                  {linkedDisplay.needsRelink ? (
                    <Badge variant="destructive">
                      No longer covers this location, needs relink
                    </Badge>
                  ) : null}
                </div>
              ) : null}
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
  }, [contractsBySlug])

  const toolbar = (
    <div className="flex flex-wrap items-center gap-4">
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
      <div className="flex items-center gap-2">
        <Label htmlFor="filter-cred-type" className="text-sm font-normal">
          Type
        </Label>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger
            id="filter-cred-type"
            className="w-48"
            aria-label="Filter by credential type"
          >
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_TYPES}>All types</SelectItem>
            {CREDENTIAL_TYPES.map((t) => (
              <SelectItem key={t.key} value={t.key}>
                {t.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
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
