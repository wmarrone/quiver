import {
  usePatchRptProviderAssignmentMutation,
  useRemoveRptProviderAssignmentMutation,
  useRptProviderAssignmentsQuery,
  useRptProvidersQuery,
} from '@/hooks/useRptProviderHours'
import { useLocationsList } from '@/hooks/useLocations'
import { EmptyState } from '@/components/common/EmptyState'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import type { LocationResponse, RptProviderLocationAssignmentResponse } from '@quiver/types'
import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'

const ALL = 'all'
const EMPTY_ASSIGNMENTS: RptProviderLocationAssignmentResponse[] = []
const EMPTY_LOCATIONS: LocationResponse[] = []

type ReportingHoursAssignmentsPanelProps = {
  onAddAssignment: () => void
}

export function ReportingHoursAssignmentsPanel({
  onAddAssignment,
}: ReportingHoursAssignmentsPanelProps) {
  const assignmentsQuery = useRptProviderAssignmentsQuery()
  const providersQuery = useRptProvidersQuery()
  const locationsQuery = useLocationsList({})
  const removeAssignment = useRemoveRptProviderAssignmentMutation()
  const patchAssignment = usePatchRptProviderAssignmentMutation()

  const [locationFilter, setLocationFilter] = useState<string>(ALL)
  const [providerFilter, setProviderFilter] = useState<string>(ALL)
  const [editAssignment, setEditAssignment] =
    useState<RptProviderLocationAssignmentResponse | null>(null)
  const [weeklyHours, setWeeklyHours] = useState('')
  const [effectiveStart, setEffectiveStart] = useState('')
  const [effectiveEnd, setEffectiveEnd] = useState('')

  const locations = locationsQuery.data ?? EMPTY_LOCATIONS
  const assignments = assignmentsQuery.data ?? EMPTY_ASSIGNMENTS

  const filteredAssignments = useMemo(() => {
    return assignments.filter((assignment) => {
      if (locationFilter !== ALL && assignment.locationSlug !== locationFilter) {
        return false
      }
      if (providerFilter !== ALL && assignment.providerSlug !== providerFilter) {
        return false
      }
      return true
    })
  }, [assignments, locationFilter, providerFilter])

  const groupedByLocation = useMemo(() => {
    const map = new Map<string, RptProviderLocationAssignmentResponse[]>()
    for (const assignment of filteredAssignments) {
      const group = map.get(assignment.locationSlug) ?? []
      group.push(assignment)
      map.set(assignment.locationSlug, group)
    }
    return [...map.entries()].sort((a, b) => {
      const nameA = a[1][0]?.locationName ?? a[0]
      const nameB = b[1][0]?.locationName ?? b[0]
      return nameA.localeCompare(nameB)
    })
  }, [filteredAssignments])

  function openEditDialog(assignment: RptProviderLocationAssignmentResponse) {
    setEditAssignment(assignment)
    setWeeklyHours(String(assignment.weeklyHours))
    setEffectiveStart(assignment.effectiveStart)
    setEffectiveEnd(assignment.effectiveEnd ?? '')
  }

  async function handleSaveEdit() {
    if (editAssignment == null || !effectiveStart) {
      return
    }
    await patchAssignment.mutateAsync({
      slug: editAssignment.slug,
      body: {
        weeklyHours: parseFloat(weeklyHours) || 0,
        effectiveStart,
        effectiveEnd: effectiveEnd.trim() === '' ? null : effectiveEnd,
      },
    })
    setEditAssignment(null)
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-medium">Provider assignments</h2>
        <Button type="button" onClick={onAddAssignment}>
          Add assignment
        </Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="grid min-w-[12rem] gap-2">
          <Label htmlFor="assignment-location-filter">Location</Label>
          <Select value={locationFilter} onValueChange={setLocationFilter}>
            <SelectTrigger id="assignment-location-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All locations</SelectItem>
              {locations.map((location) => (
                <SelectItem key={location.slug} value={location.slug}>
                  {location.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid min-w-[12rem] gap-2">
          <Label htmlFor="assignment-provider-filter">Provider</Label>
          <Select value={providerFilter} onValueChange={setProviderFilter}>
            <SelectTrigger id="assignment-provider-filter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All providers</SelectItem>
              {(providersQuery.data ?? []).map((provider) => {
                const name =
                  provider.fullName?.trim() ||
                  [provider.givenName, provider.familyName].filter(Boolean).join(' ').trim()
                return (
                  <SelectItem key={provider.slug} value={provider.slug} data-slug={provider.slug}>
                    {name.length > 0 ? name : '—'}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </div>
      </div>

      {(providersQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No EHR providers found"
          description="Sync staff from your EHR or mark staff as providers before creating assignments."
        />
      ) : null}

      {groupedByLocation.length === 0 ? (
        <div className="space-y-3">
          <EmptyState
            title="No assignments yet"
            description="Add a provider assignment to start computing monthly hours."
          />
          <Button type="button" onClick={onAddAssignment}>
            Add assignment
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {groupedByLocation.map(([locationSlug, locationAssignments]) => (
            <LocationAssignmentGroup
              key={locationSlug}
              locationSlug={locationSlug}
              assignments={locationAssignments}
              onEdit={openEditDialog}
              onRemove={(slug) => removeAssignment.mutate(slug)}
            />
          ))}
        </div>
      )}

      <Dialog
        open={editAssignment != null}
        onOpenChange={(open) => !open && setEditAssignment(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit assignment</DialogTitle>
            <DialogDescription>
              Update weekly hours and the effective date range for this provider assignment.
            </DialogDescription>
          </DialogHeader>
          {editAssignment != null ? (
            <div className="grid gap-4 py-2">
              <div className="text-sm">
                <div className="font-medium">{editAssignment.providerName?.trim() || '—'}</div>
                <div className="text-muted-foreground">{editAssignment.locationName}</div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-weeklyHours">Weekly hours</Label>
                <Input
                  id="edit-weeklyHours"
                  type="number"
                  min="0"
                  step="0.25"
                  value={weeklyHours}
                  onChange={(event) => setWeeklyHours(event.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-effectiveStart">Effective start</Label>
                <Input
                  id="edit-effectiveStart"
                  type="date"
                  value={effectiveStart}
                  onChange={(event) => setEffectiveStart(event.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="edit-effectiveEnd">Effective end (optional)</Label>
                <Input
                  id="edit-effectiveEnd"
                  type="date"
                  value={effectiveEnd}
                  onChange={(event) => setEffectiveEnd(event.target.value)}
                />
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={patchAssignment.isPending}
              onClick={() => setEditAssignment(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={patchAssignment.isPending || !effectiveStart}
              onClick={() => void handleSaveEdit()}
            >
              {patchAssignment.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function LocationAssignmentGroup({
  locationSlug,
  assignments,
  onEdit,
  onRemove,
}: {
  locationSlug: string
  assignments: RptProviderLocationAssignmentResponse[]
  onEdit: (assignment: RptProviderLocationAssignmentResponse) => void
  onRemove: (slug: string) => void
}) {
  const locationName = assignments[0]?.locationName?.trim() || '—'

  return (
    <Collapsible defaultOpen className="rounded-lg border">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
          data-slug={locationSlug}
        >
          <div className="flex items-center gap-2">
            <ChevronDown className="size-4 shrink-0 transition-transform [[data-state=open]_&]:rotate-180" />
            <span className="font-medium">{locationName}</span>
            <Badge variant="secondary">{assignments.length} providers</Badge>
          </div>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t px-4 py-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Weekly hours</TableHead>
              <TableHead>Effective</TableHead>
              <TableHead className="w-[160px]" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {assignments.map((assignment) => (
              <TableRow key={assignment.slug} data-slug={assignment.slug}>
                <TableCell data-slug={assignment.providerSlug}>
                  {assignment.providerName?.trim() || '—'}
                </TableCell>
                <TableCell>{assignment.weeklyHours}</TableCell>
                <TableCell>
                  {assignment.effectiveStart}
                  {assignment.effectiveEnd ? ` – ${assignment.effectiveEnd}` : ' – ongoing'}
                </TableCell>
                <TableCell>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onEdit(assignment)}
                    >
                      Edit
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onRemove(assignment.slug)}
                    >
                      Remove
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CollapsibleContent>
    </Collapsible>
  )
}
