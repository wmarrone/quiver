import { ReportingHoursAssignmentsPanel } from '@/components/reporting/ReportingHoursAssignmentsPanel'
import { ReportingHoursMonthlyGrid } from '@/components/reporting/ReportingHoursMonthlyGrid'
import { ReportingHoursSetupWizard } from '@/components/reporting/ReportingHoursSetupWizard'
import { monthlyHoursQueryRange } from '@/components/reporting/reportingHoursGridUtils'
import {
  useCreateRptProviderAssignmentMutation,
  useRptLocationMonthlyHoursQuery,
  useRptProvidersQuery,
} from '@/hooks/useRptProviderHours'
import { useLocationsList } from '@/hooks/useLocations'
import type { LocationResponse, RptLocationOpeningContext } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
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
import { useEffect, useMemo, useState } from 'react'

const EMPTY_LOCATIONS: LocationResponse[] = []
const EMPTY_OPENING_CONTEXT: RptLocationOpeningContext[] = []
const EMPTY_CELLS: never[] = []

export function ReportingHoursAdmin() {
  const locationsQuery = useLocationsList({})
  const providersQuery = useRptProvidersQuery()
  const createAssignment = useCreateRptProviderAssignmentMutation()

  const locations = locationsQuery.data ?? EMPTY_LOCATIONS
  const [selectedLocationSlug, setSelectedLocationSlug] = useState<string | null>(null)
  const [knownEffectiveOpenedOnByLocation, setKnownEffectiveOpenedOnByLocation] = useState<
    Record<string, string>
  >({})

  const activeLocationSlug = useMemo(() => {
    if (locations.length === 0) {
      return null
    }
    if (
      selectedLocationSlug != null &&
      locations.some((location) => location.slug === selectedLocationSlug)
    ) {
      return selectedLocationSlug
    }
    return locations[0]!.slug
  }, [locations, selectedLocationSlug])

  const bootstrapOpenedOn = useMemo(() => {
    if (activeLocationSlug == null) {
      return null
    }
    return locations.find((location) => location.slug === activeLocationSlug)?.openedOn ?? null
  }, [activeLocationSlug, locations])

  const effectiveOpenedOn = useMemo(() => {
    if (activeLocationSlug == null) {
      return null
    }
    return knownEffectiveOpenedOnByLocation[activeLocationSlug] ?? bootstrapOpenedOn ?? null
  }, [activeLocationSlug, bootstrapOpenedOn, knownEffectiveOpenedOnByLocation])

  const monthlyRange = useMemo(() => monthlyHoursQueryRange(effectiveOpenedOn), [effectiveOpenedOn])

  const monthlyQuery = useRptLocationMonthlyHoursQuery(monthlyRange)
  const openingContextFromApi = monthlyQuery.data?.locationOpeningContext

  useEffect(() => {
    if (openingContextFromApi == null) {
      return
    }

    setKnownEffectiveOpenedOnByLocation((current) => {
      let next = current
      for (const entry of openingContextFromApi) {
        if (
          entry.effectiveOpenedOn != null &&
          current[entry.locationSlug] !== entry.effectiveOpenedOn
        ) {
          if (next === current) {
            next = { ...current }
          }
          next[entry.locationSlug] = entry.effectiveOpenedOn
        }
      }
      return next
    })
  }, [openingContextFromApi])

  const openingContext = openingContextFromApi ?? EMPTY_OPENING_CONTEXT

  const selectedOpeningContext = useMemo(() => {
    if (activeLocationSlug == null) {
      return null
    }
    return openingContext.find((entry) => entry.locationSlug === activeLocationSlug) ?? null
  }, [activeLocationSlug, openingContext])

  const [dialogOpen, setDialogOpen] = useState(false)
  const [wizardOpen, setWizardOpen] = useState(false)
  const [locationSlug, setLocationSlug] = useState<string | undefined>(undefined)
  const [providerSlug, setProviderSlug] = useState<string | undefined>(undefined)
  const [weeklyHours, setWeeklyHours] = useState('40')
  const [effectiveStart, setEffectiveStart] = useState('')
  const [effectiveEnd, setEffectiveEnd] = useState('')

  async function handleCreateAssignment() {
    if (!locationSlug || !providerSlug || !effectiveStart) {
      return
    }
    await createAssignment.mutateAsync({
      locationSlug,
      providerSlug,
      weeklyHours: parseFloat(weeklyHours) || 0,
      effectiveStart,
      effectiveEnd: effectiveEnd.trim() === '' ? null : effectiveEnd,
    })
    setDialogOpen(false)
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Provider hours</h1>
          <p className="text-muted-foreground text-sm">
            Nominal weekly hours assigned to each location. Monthly totals prorate by active days,
            round to the nearest hour, and can be overridden for historical corrections.
          </p>
        </div>
        <Button type="button" variant="outline" onClick={() => setWizardOpen(true)}>
          Suggest from appointments
        </Button>
      </div>

      <ReportingHoursAssignmentsPanel onAddAssignment={() => setDialogOpen(true)} />

      <section className="space-y-3">
        <h2 className="text-lg font-medium">Monthly hours by location</h2>
        {activeLocationSlug != null ? (
          <ReportingHoursMonthlyGrid
            locations={locations}
            openingContext={openingContext}
            cells={monthlyQuery.data?.cells ?? EMPTY_CELLS}
            selectedLocationSlug={activeLocationSlug}
            onSelectedLocationSlugChange={setSelectedLocationSlug}
            isLoading={monthlyQuery.isLoading}
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            Add a location before configuring monthly provider hours.
          </p>
        )}
        {selectedOpeningContext?.openedOn == null &&
        selectedOpeningContext?.effectiveOpenedOn != null ? (
          <p className="text-muted-foreground text-xs">
            To report hours before the first appointment month, set an opening date on the location
            record.
          </p>
        ) : null}
      </section>

      <ReportingHoursSetupWizard open={wizardOpen} onOpenChange={setWizardOpen} />

      {dialogOpen ? (
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add provider assignment</DialogTitle>
              <DialogDescription>
                Assign weekly provider hours to a location with an effective date range.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 py-2">
              <div className="grid gap-2">
                <Label htmlFor="provider">Provider</Label>
                <Select value={providerSlug} onValueChange={setProviderSlug}>
                  <SelectTrigger id="provider">
                    <SelectValue placeholder="Select provider" />
                  </SelectTrigger>
                  <SelectContent>
                    {(providersQuery.data ?? []).map((provider) => {
                      const name =
                        provider.fullName?.trim() ||
                        [provider.givenName, provider.familyName].filter(Boolean).join(' ').trim()
                      return (
                        <SelectItem
                          key={provider.slug}
                          value={provider.slug}
                          data-slug={provider.slug}
                        >
                          {name.length > 0 ? name : '—'}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="location">Location</Label>
                <Select value={locationSlug} onValueChange={setLocationSlug}>
                  <SelectTrigger id="location">
                    <SelectValue placeholder="Select location" />
                  </SelectTrigger>
                  <SelectContent>
                    {locations.map((location) => (
                      <SelectItem key={location.slug} value={location.slug}>
                        {location.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="weeklyHours">Weekly hours</Label>
                <Input
                  id="weeklyHours"
                  type="number"
                  min="0"
                  step="0.25"
                  value={weeklyHours}
                  onChange={(event) => setWeeklyHours(event.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="effectiveStart">Effective start</Label>
                <Input
                  id="effectiveStart"
                  type="date"
                  value={effectiveStart}
                  onChange={(event) => setEffectiveStart(event.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="effectiveEnd">Effective end (optional)</Label>
                <Input
                  id="effectiveEnd"
                  type="date"
                  value={effectiveEnd}
                  onChange={(event) => setEffectiveEnd(event.target.value)}
                />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={createAssignment.isPending}
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={
                  createAssignment.isPending || !locationSlug || !providerSlug || !effectiveStart
                }
                onClick={() => void handleCreateAssignment()}
              >
                {createAssignment.isPending ? 'Saving…' : 'Save'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
