import { ORG_TYPE_BY_CODE } from '@quiver/types'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'
import type { OrgNetworkNodeData } from './types.js'
import { orgTypeIcon } from './orgTypeIcons.js'

export function OrgNetworkNode({ data }: NodeProps) {
  const d = data as OrgNetworkNodeData
  const { org, isFocused, isDetailOpen, access } = d
  const typeDef = ORG_TYPE_BY_CODE.get(org.type)
  const typeKey = typeDef?.key ?? 'network'
  const Icon = orgTypeIcon(typeKey)
  const deactivated = org.deactivatedAt != null

  const ariaParts = [
    org.name,
    typeDef?.name ?? 'Organization',
    org.isHipaaCe ? 'HIPAA covered entity' : null,
    org.representsPracticeBusiness ? 'Represents practice business' : null,
    deactivated ? 'Deactivated' : null,
    access != null ? `Access ${access.accessLevel}` : null,
    access != null && !access.canAccessPhi ? 'PHI blocked' : null,
  ].filter(Boolean)

  return (
    <div
      className={cn(
        'org-network-node bg-card text-card-foreground w-[220px] rounded-lg border px-3 py-2 shadow-sm',
        'border-border',
        isDetailOpen && 'border-primary ring-primary/25 ring-2',
        isFocused && !isDetailOpen && 'border-primary/70 ring-primary/15 ring-1',
        deactivated && 'opacity-60',
      )}
      aria-label={ariaParts.join('; ')}
    >
      <Handle type="target" position={Position.Top} className="!bg-border !h-2 !w-2" />
      <div className="flex items-start gap-2">
        <Icon className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium leading-tight">{org.name}</p>
          <p className="text-muted-foreground truncate text-xs">{org.slug}</p>
          <p className="text-muted-foreground text-xs">{typeDef?.name}</p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {org.isHipaaCe ? (
          <Badge variant="outline" className="text-[10px]">
            HIPAA CE
          </Badge>
        ) : null}
        {org.representsPracticeBusiness ? (
          <Badge variant="outline" className="text-[10px]">
            Practice biz
          </Badge>
        ) : null}
        {deactivated ? (
          <Badge variant="secondary" className="text-[10px]">
            Deactivated
          </Badge>
        ) : null}
        {access != null ? (
          <Badge variant="outline" className="text-[10px]">
            {access.accessLevel}
            {!access.canAccessPhi ? ' · no PHI' : ''}
          </Badge>
        ) : null}
      </div>
      <Handle type="source" position={Position.Bottom} className="!bg-border !h-2 !w-2" />
    </div>
  )
}
