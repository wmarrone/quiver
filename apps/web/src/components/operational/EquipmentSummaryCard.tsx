import {
  daysUntil,
  formatDueLabel,
  severityForDays,
  type AttentionItem,
  type Severity,
} from '@/components/operational/opsSignals'
import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import { formatUsdCompactFromCents } from '@/lib/format'
import type { EquipmentResponse } from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  EQUIPMENT_CONDITION_BY_KEY,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { cn } from '@quiver/core-ui/lib/utils'
import { Link } from 'react-router-dom'

type EquipmentSummaryCardProps = {
  equipment: EquipmentResponse
  /** Resolved location names keyed by slug. */
  locationNamesBySlug?: Map<string, string>
  hideOwner?: boolean
  onEdit: (equipment: EquipmentResponse) => void
}

function typeLabel(e: EquipmentResponse): string {
  if (e.category === 'audiology') {
    return AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType
  }
  return BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType
}

function displayName(e: EquipmentResponse): string {
  const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
  if (parts.length > 0) return parts.join(' ')
  return typeLabel(e)
}

function worstSeverity(items: AttentionItem[]): Severity | null {
  let worst: Severity | null = null
  for (const item of items) {
    if (item.severity === 'critical') return 'critical'
    if (item.severity === 'warning') worst = 'warning'
    else if (item.severity === 'info' && worst == null) worst = 'info'
  }
  return worst
}

function severityBadge(worst: Severity | null) {
  if (worst == null) {
    return (
      <Badge variant="outline" className="border-forest/30 bg-forest/10 text-forest">
        All clear
      </Badge>
    )
  }
  if (worst === 'critical') {
    return (
      <Badge variant="outline" className="border-destructive/40 bg-destructive/10 text-destructive">
        Critical
      </Badge>
    )
  }
  if (worst === 'warning') {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
      >
        Needs attention
      </Badge>
    )
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      Watch
    </Badge>
  )
}

export function equipmentAttentionItems(
  e: EquipmentResponse,
  now: Date = new Date(),
): AttentionItem[] {
  const items: AttentionItem[] = []
  const calDays = daysUntil(e.calibrationDueDate, now)
  const calSev = severityForDays(calDays)
  if (calSev != null) {
    items.push({
      id: `calibration:${e.slug}`,
      kind: 'calibration',
      severity: calSev,
      title: 'Calibration due',
      detail: formatDueLabel(calDays, e.calibrationDueDate),
      dueDate: e.calibrationDueDate,
      daysUntil: calDays,
      section: 'equipment',
    })
  }
  const warDays = daysUntil(e.warrantyExpiration, now)
  const warSev = severityForDays(warDays)
  if (warSev != null) {
    items.push({
      id: `warranty:${e.slug}`,
      kind: 'warranty',
      severity: warSev,
      title: 'Warranty expiring',
      detail: formatDueLabel(warDays, e.warrantyExpiration),
      dueDate: e.warrantyExpiration,
      daysUntil: warDays,
      section: 'equipment',
    })
  }
  return items
}

export function EquipmentSummaryCard({
  equipment: e,
  locationNamesBySlug,
  hideOwner = false,
  onEdit,
}: EquipmentSummaryCardProps) {
  const name = displayName(e)
  const type = typeLabel(e)
  const conditionLabel =
    e.condition != null ? (EQUIPMENT_CONDITION_BY_KEY.get(e.condition)?.name ?? e.condition) : null
  const attention = equipmentAttentionItems(e)
  const locationLabels = e.locationSlugs.map(
    (slug) => locationNamesBySlug?.get(slug) ?? slug,
  )

  return (
    <Card
      className={cn(
        'flex h-full flex-col transition-shadow hover:shadow-md',
        worstSeverity(attention) === 'critical' && 'border-destructive/40',
        e.deactivatedAt != null && 'opacity-70',
      )}
    >
      <CardHeader className="space-y-2 pb-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="text-base leading-snug">{name}</CardTitle>
            {!hideOwner ? (
              <p className="text-muted-foreground mt-0.5 text-xs" data-slug={e.ownerOrgSlug}>
                {e.ownerName?.trim() || '—'}
              </p>
            ) : null}
          </div>
          {e.deactivatedAt != null ? (
            <Badge variant="outline">Deactivated</Badge>
          ) : (
            severityBadge(worstSeverity(attention))
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="secondary" className="text-xs font-normal">
            {type}
          </Badge>
          {conditionLabel != null ? (
            <Badge variant="outline" className="text-xs font-normal">
              {conditionLabel}
            </Badge>
          ) : null}
          {e.isSpare ? (
            <Badge variant="outline" className="text-xs font-normal">
              Spare
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3 pb-3">
        <div className="text-muted-foreground flex flex-col gap-1 text-xs">
          {e.serialNumber != null && e.serialNumber.length > 0 ? (
            <span>
              Serial <span className="text-foreground font-mono">{e.serialNumber}</span>
            </span>
          ) : (
            <span>No serial on file</span>
          )}
          {e.currentValueCents != null ? (
            <span>
              Value{' '}
              <span className="text-foreground font-medium tabular-nums">
                {formatUsdCompactFromCents(e.currentValueCents)}
              </span>
            </span>
          ) : null}
          <span>
            Locations{' '}
            {locationLabels.length === 0 ? (
              <span className="text-foreground">—</span>
            ) : (
              <span className="text-foreground">
                {locationLabels.map((label, i) => {
                  const slug = e.locationSlugs[i]!
                  return (
                    <span key={slug}>
                      {i > 0 ? ', ' : null}
                      <Link
                        to={`/operational/locations/${encodeURIComponent(slug)}`}
                        className="text-primary hover:underline"
                      >
                        {label}
                      </Link>
                    </span>
                  )
                })}
              </span>
            )}
          </span>
        </div>
        <OpsAttentionPanel items={attention} variant="compact" />
      </CardContent>
      <CardFooter className="pt-0">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={e.deactivatedAt != null}
          onClick={() => onEdit(e)}
        >
          Edit
        </Button>
      </CardFooter>
    </Card>
  )
}
