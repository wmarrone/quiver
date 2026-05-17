import {
  ORG_TYPE_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_CODE,
  type OrgRelationshipResponse,
  type OrgResponse,
} from '@quiver/types'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

type OrgNetworkTableViewProps = {
  orgs: OrgResponse[]
  relationships: OrgRelationshipResponse[]
  orgById: Map<number, OrgResponse>
  onSelectOrg?: (org: OrgResponse) => void
}

export function OrgNetworkTableView({
  orgs,
  relationships,
  orgById,
  onSelectOrg,
}: OrgNetworkTableViewProps) {
  return (
    <div className="space-y-6 overflow-auto">
      <section>
        <h3 className="mb-2 text-sm font-medium">Organizations</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Flags</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orgs.map((o) => (
              <TableRow
                key={o.id}
                className={onSelectOrg != null ? 'cursor-pointer' : undefined}
                onClick={() => onSelectOrg?.(o)}
                tabIndex={onSelectOrg != null ? 0 : undefined}
                onKeyDown={(e) => {
                  if (onSelectOrg != null && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    onSelectOrg(o)
                  }
                }}
              >
                <TableCell>{o.name}</TableCell>
                <TableCell>{o.slug}</TableCell>
                <TableCell>{ORG_TYPE_BY_CODE.get(o.type)?.name ?? o.type}</TableCell>
                <TableCell className="text-xs">
                  {[
                    o.isHipaaCe && 'HIPAA CE',
                    o.representsPracticeBusiness && 'Practice biz',
                    o.deactivatedAt && 'Deactivated',
                  ]
                    .filter(Boolean)
                    .join(', ') || '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-medium">Relationships</h3>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Source</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Context</TableHead>
              <TableHead>HIPAA BA</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {relationships.map((r) => {
              const src = orgById.get(r.sourceOrgId)
              const tgt = orgById.get(r.targetOrgId)
              const ctx = RELATIONSHIP_CONTEXT_BY_CODE.get(r.context)
              return (
                <TableRow key={r.id}>
                  <TableCell>{src?.name ?? r.sourceOrgId}</TableCell>
                  <TableCell>{tgt?.name ?? r.targetOrgId}</TableCell>
                  <TableCell>{ctx?.name ?? r.context}</TableCell>
                  <TableCell>{r.isHipaaBa ? 'Yes' : 'No'}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </section>
    </div>
  )
}
