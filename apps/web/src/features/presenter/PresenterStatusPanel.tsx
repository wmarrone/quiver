import type { ComponentType } from 'react'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { formatDateTime } from '@/lib/format'
import type { PresenterWallShowing } from '@quiver/types'

interface VisitOption {
  slug: string
  scheduledAt: string | null
  appointmentType: { name: string } | null
}

/** Pairing, what the wall is showing, the visit, and provider-only notes. */
export function PresenterStatusPanel(props: {
  marker: string
  connected: boolean
  waiting: boolean
  showing: PresenterWallShowing | null
  showingName: string | null
  visitSlug: string
  visits: readonly VisitOption[]
  onVisitChange: (visitSlug: string) => void
  providerNotes: string | null
  /** Provider-only tools supplied by the live screen. The view does not name a screen (C14). */
  LiveTools: ComponentType | null
}) {
  const {
    marker,
    connected,
    waiting,
    showing,
    showingName,
    visitSlug,
    visits,
    onVisitChange,
    providerNotes,
    LiveTools,
  } = props
  return (
    <Card>
      <CardHeader>
        <CardTitle>Display status</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-muted-foreground">Pairing code</span>
          <span
            className="rounded border px-3 py-1 font-mono text-lg tracking-widest"
            data-testid="provider-pairing-marker"
          >
            {marker}
          </span>
          <Badge variant={connected ? 'success' : 'warning'}>
            {connected ? 'Connected' : waiting ? 'Waiting' : 'Not connected'}
          </Badge>
        </div>
        <p data-testid="wall-showing">
          On the display now:{' '}
          <strong>
            {showing == null
              ? 'Unknown'
              : showing.kind === 'neutral'
                ? 'Neutral screen'
                : (showingName ?? showing.screenKey)}
          </strong>
        </p>
        <div className="flex max-w-sm flex-col gap-1">
          <Label htmlFor="presenter-session-visit">Visit</Label>
          <Select value={visitSlug} onValueChange={onVisitChange} disabled={visits.length === 0}>
            <SelectTrigger id="presenter-session-visit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {visits.map((v) => (
                <SelectItem key={v.slug} value={v.slug}>
                  {formatDateTime(v.scheduledAt)}
                  {v.appointmentType != null ? ` · ${v.appointmentType.name}` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {providerNotes != null ? (
          <div className="rounded border p-3" data-testid="provider-notes">
            <p className="text-muted-foreground text-xs font-medium uppercase">
              Notes for you (not on the display)
            </p>
            <p>{providerNotes}</p>
          </div>
        ) : null}
        {LiveTools != null ? (
          <div>
            <LiveTools />
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
