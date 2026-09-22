import {
  useApplyRptSetupSuggestionsMutation,
  useRptSetupSuggestionsQuery,
} from '@/hooks/useRptProviderHours'
import { usePatientCohortFullRefresh } from '@/components/reporting/RptPatientCohortRefreshCard'
import { useSessionQuery } from '@/hooks/useSession'
import type {
  ApplyRptSetupSuggestionsRequest,
  LocationHoursEntry,
  QuiverAppointmentTypeKey,
  RptSetupSuggestionsQuery,
  RptSuggestionSetupAction,
  UsTimeZoneId,
} from '@quiver/types'
import {
  DAYS_OF_WEEK,
  OPERATING_SCHEDULES,
  QUIVER_APPOINTMENT_TYPES,
  US_TIME_ZONES,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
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
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

const STEPS = ['Providers', 'Locations', 'Appointment types', 'Provider hours'] as const
const UNMAPPED = '__unmapped__'

/** People the Providers step still treats as providers: already marked, or still checked. */
export function confirmedProviderSlugs(
  candidates: readonly { slug: string; isProvider: boolean }[],
  confirmSlugs: ReadonlySet<string>,
): Set<string> {
  const kept = new Set<string>()
  for (const candidate of candidates) {
    if (candidate.isProvider || confirmSlugs.has(candidate.slug)) kept.add(candidate.slug)
  }
  return kept
}

type LocationDraft = {
  hoursAction: RptSuggestionSetupAction
  scheduleAction: RptSuggestionSetupAction
  timeZone: UsTimeZoneId
  openedOn: string | null
  operatingSchedule: string | null
  hours: LocationHoursEntry[]
  envelopeSig: string
}

type TypeDraft = {
  action: RptSuggestionSetupAction
  quiverAppointmentTypeKey: QuiverAppointmentTypeKey | null
}

type AssignmentDraft = {
  selected: boolean
  action: RptSuggestionSetupAction
  weeklyHours: string
  effectiveStart: string
}

function dayLabel(code: number): string {
  return DAYS_OF_WEEK.find((d) => d.code === code)?.shortName ?? String(code)
}

function writableHours(
  windows: readonly { dayOfWeek: number; opensAt: string | null; closesAt: string | null }[],
): LocationHoursEntry[] {
  return windows.flatMap((window) => {
    if (window.opensAt == null || window.closesAt == null) return []
    return [
      {
        dayOfWeek: window.dayOfWeek,
        opensAt: window.opensAt,
        closesAt: window.closesAt,
        isClosed: false,
      },
    ]
  })
}

function envelopeSig(loc: {
  timeZone: string
  windowStart: string
  weekdayWindows: readonly { dayOfWeek: number; opensAt: string | null; closesAt: string | null }[]
}): string {
  return `${loc.timeZone}|${loc.windowStart}|${loc.weekdayWindows
    .map((window) => `${window.dayOfWeek}:${window.opensAt ?? ''}-${window.closesAt ?? ''}`)
    .join(',')}`
}

/** Display a stored HH:MM clock as 12-hour time. 24:00 is midnight. */
function formatClinicTime(value: string | null | undefined): string {
  if (value == null || value === '') return '—'
  const match = /^(\d{1,2}):(\d{2})/.exec(value)
  if (match == null) return value
  const hours = Number(match[1]) % 24
  const minutes = match[2]
  const suffix = hours >= 12 ? 'PM' : 'AM'
  const hour12 = hours % 12 === 0 ? 12 : hours % 12
  return `${hour12}:${minutes} ${suffix}`
}

function clockCopy(sources: readonly string[], mixed: boolean): string {
  if (sources.length === 0) return 'No eligible visits in the window for this site.'
  if (mixed) {
    return 'Nightly-file and live EHR visits are both in this window. Times are converted through the clinic time zone.'
  }
  if (sources.includes('csv') && !sources.includes('api')) {
    return 'Times converted through the clinic time zone from the nightly file.'
  }
  return 'Times converted through the clinic time zone from live EHR stamps.'
}

export function ReportingHoursSetupWizard({
  open,
  onOpenChange,
  initialStep = 0,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Step to show when the dialog opens. 0 providers, 1 locations, 2 appointment types, 3 provider hours. */
  initialStep?: 0 | 1 | 2 | 3
}) {
  const session = useSessionQuery()
  const unrestricted =
    session.data?.principal.nonclinicalScopeKind == null ||
    session.data.principal.nonclinicalScopeKind === 'unrestricted'
  const [step, setStep] = useState<number>(initialStep)
  const [tzOverrides, setTzOverrides] = useState<Record<string, UsTimeZoneId>>({})
  const query: RptSetupSuggestionsQuery = useMemo(
    () => (Object.keys(tzOverrides).length > 0 ? { timeZoneByLocationSlug: tzOverrides } : {}),
    [tzOverrides],
  )
  const previewQuery = useRptSetupSuggestionsQuery(query, open)
  const applyMutation = useApplyRptSetupSuggestionsMutation()
  const { refreshFromEarliestData, isPending: refreshPending } = usePatientCohortFullRefresh()

  const [confirmSlugs, setConfirmSlugs] = useState<Set<string>>(new Set())
  const [locationDrafts, setLocationDrafts] = useState<Record<string, LocationDraft>>({})
  const [typeDrafts, setTypeDrafts] = useState<Record<string, TypeDraft>>({})
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, AssignmentDraft>>({})
  const [seeded, setSeeded] = useState(false)
  const [applied, setApplied] = useState(false)
  const envelopeRef = useRef<Record<string, string>>({})

  const preview = previewQuery.data
  const noEligibleVisits = preview != null && preview.diagnostics.eligibleVisitCount === 0
  const keptProviderSlugs = useMemo(
    () => confirmedProviderSlugs(preview?.providerCandidates ?? [], confirmSlugs),
    [preview, confirmSlugs],
  )
  const visibleAssignments = useMemo(
    () =>
      (preview?.assignments ?? []).filter((row) => keptProviderSlugs.has(row.providerSlug)),
    [preview, keptProviderSlugs],
  )

  useEffect(() => {
    if (!open) {
      setStep(initialStep)
      setSeeded(false)
      setApplied(false)
      setTzOverrides({})
      envelopeRef.current = {}
      return
    }
    if (preview == null) return
    if (!seeded) {
      setConfirmSlugs(
        new Set(preview.providerCandidates.filter((c) => c.defaultChecked).map((c) => c.slug)),
      )
      const nextLocations: Record<string, LocationDraft> = {}
      for (const loc of preview.locations) {
        const sig = envelopeSig(loc)
        envelopeRef.current[loc.locationSlug] = sig
        nextLocations[loc.locationSlug] = {
          hoursAction: loc.hoursAction,
          scheduleAction: loc.scheduleAction,
          timeZone: loc.timeZone,
          openedOn: loc.proposedOpenedOn,
          operatingSchedule: loc.proposedOperatingSchedule,
          hours: writableHours(loc.weekdayWindows),
          envelopeSig: sig,
        }
      }
      setLocationDrafts(nextLocations)
      const nextTypes: Record<string, TypeDraft> = {}
      for (const type of preview.appointmentTypes) {
        nextTypes[type.slug] = {
          action: type.action,
          quiverAppointmentTypeKey: type.suggestedKey,
        }
      }
      setTypeDrafts(nextTypes)
      const nextAssignments: Record<string, AssignmentDraft> = {}
      for (const row of preview.assignments) {
        nextAssignments[`${row.providerSlug}:${row.locationSlug}`] = {
          selected: row.defaultChecked,
          action: row.action,
          weeklyHours: String(row.weeklyHours),
          effectiveStart: row.effectiveStart,
        }
      }
      setAssignmentDrafts(nextAssignments)
      setSeeded(true)
      return
    }

    const changedSlugs = new Set<string>()
    for (const loc of preview.locations) {
      const sig = envelopeSig(loc)
      if (envelopeRef.current[loc.locationSlug] !== sig) changedSlugs.add(loc.locationSlug)
    }
    if (changedSlugs.size === 0) return
    setLocationDrafts((current) => {
      const next = { ...current }
      for (const loc of preview.locations) {
        if (!changedSlugs.has(loc.locationSlug)) continue
        const sig = envelopeSig(loc)
        envelopeRef.current[loc.locationSlug] = sig
        const previous = next[loc.locationSlug]
        next[loc.locationSlug] = {
          hoursAction: previous?.hoursAction ?? loc.hoursAction,
          scheduleAction: previous?.scheduleAction ?? loc.scheduleAction,
          timeZone: loc.timeZone,
          openedOn: previous?.openedOn ?? loc.proposedOpenedOn,
          operatingSchedule: loc.proposedOperatingSchedule,
          hours: writableHours(loc.weekdayWindows),
          envelopeSig: sig,
        }
      }
      return next
    })
    setAssignmentDrafts((current) => {
      const next = { ...current }
      for (const row of preview.assignments) {
        if (!changedSlugs.has(row.locationSlug)) continue
        const key = `${row.providerSlug}:${row.locationSlug}`
        const previous = next[key]
        next[key] = {
          selected: previous?.selected ?? row.defaultChecked,
          action: previous?.action ?? row.action,
          weeklyHours: String(row.weeklyHours),
          effectiveStart: row.effectiveStart,
        }
      }
      return next
    })
  }, [initialStep, open, preview, seeded])

  function assignmentKey(providerSlug: string, locationSlug: string): string {
    return `${providerSlug}:${locationSlug}`
  }

  async function handleApply() {
    if (preview == null || noEligibleVisits) return
    const body: ApplyRptSetupSuggestionsRequest = {}
    if (unrestricted) {
      body.confirmProviderSlugs = [...confirmSlugs]
      body.appointmentTypes = preview.appointmentTypes.map((type) => {
        const draft = typeDrafts[type.slug]
        return {
          slug: type.slug,
          action: draft?.action ?? 'skip',
          quiverAppointmentTypeKey: draft?.quiverAppointmentTypeKey ?? null,
        }
      })
    }
    body.locations = preview.locations.map((loc) => {
      const draft = locationDrafts[loc.locationSlug]
      return {
        locationSlug: loc.locationSlug,
        hoursAction: draft?.hoursAction ?? 'skip',
        scheduleAction: draft?.scheduleAction ?? 'skip',
        timeZone: draft?.timeZone ?? loc.timeZone,
        openedOn: draft?.openedOn ?? null,
        operatingSchedule: draft?.operatingSchedule ?? null,
        hours: draft?.hours ?? [],
      }
    })
    body.assignments = preview.assignments
      .filter((row) => keptProviderSlugs.has(row.providerSlug))
      .filter((row) => assignmentDrafts[assignmentKey(row.providerSlug, row.locationSlug)]?.selected)
      .map((row) => {
        const draft = assignmentDrafts[assignmentKey(row.providerSlug, row.locationSlug)]!
        return {
          locationSlug: row.locationSlug,
          providerSlug: row.providerSlug,
          action: draft.action,
          weeklyHours: parseFloat(draft.weeklyHours) || row.weeklyHours,
          effectiveStart: draft.effectiveStart,
          effectiveEnd: null,
        }
      })

    try {
      const result = await applyMutation.mutateAsync(body)
      toast.success(
        `Setup applied: ${result.providersConfirmed} providers, ${result.locationsUpdated} locations, ${result.assignmentsCreated + result.assignmentsPatched} assignments`,
      )
      setApplied(true)
    } catch {
      toast.error('Failed to apply suggested setup')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle>Suggest from appointments</DialogTitle>
          <DialogDescription>
            Guess office hours, providers, type maps, and weekly assignments from the last 12
            complete weeks of visits. Review each step, then apply once.
          </DialogDescription>
        </DialogHeader>

        <div className="text-muted-foreground flex flex-wrap gap-2 text-xs">
          {STEPS.map((label, index) => (
            <span key={label} className={index === step ? 'text-foreground font-medium' : undefined}>
              {index + 1}. {label}
            </span>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-2">
          {previewQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : previewQuery.isError || preview == null ? (
            <p className="text-destructive text-sm" role="alert">
              Failed to load visit-based suggestions.
            </p>
          ) : applied ? (
            <div className="space-y-3">
              <p className="text-sm">
                Setup saved. Refresh patient cohorts from the maps that were just written. A long
                range can time out in the browser while the server is still recomputing.
              </p>
              {unrestricted ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={refreshPending}
                  onClick={() => void refreshFromEarliestData()}
                >
                  {refreshPending ? (
                    <>
                      <Spinner className="mr-2 size-4" />
                      Refreshing cohorts…
                    </>
                  ) : (
                    'Refresh cohorts'
                  )}
                </Button>
              ) : (
                <p className="text-muted-foreground text-sm">
                  Refresh cohorts needs practice-wide access.
                </p>
              )}
            </div>
          ) : preview.diagnostics.eligibleVisitCount === 0 ? (
            <p className="text-muted-foreground text-sm">
              No eligible appointments in the last 12 complete weeks. Run{' '}
              <strong>Sync appointments from date</strong> on the EHR connection, then try again.
            </p>
          ) : (
            <>
              {preview.diagnostics.missingProviderIdCount > 0 &&
              preview.diagnostics.staffedVisitCount === 0 ? (
                <p className="text-muted-foreground mb-3 text-sm">
                  {preview.diagnostics.missingProviderIdCount} visits have no provider id. Nightly
                  appointment files are not enough — run <strong>Sync appointments from date</strong>{' '}
                  so staff can be guessed. Location hours can still be suggested from timed visits.
                </p>
              ) : null}
              {preview.diagnostics.rowCapHit ? (
                <p className="text-muted-foreground mb-3 text-sm">
                  The visit window hit the {preview.diagnostics.rowCap} row cap. Suggestions may be
                  incomplete.
                </p>
              ) : null}
              {preview.diagnostics.noEndStampCount > 0 ? (
                <p className="text-muted-foreground mb-3 text-sm">
                  {preview.diagnostics.noEndStampCount} visits have a start and no end stamp. Those
                  weekdays can be counted, and they are not written as open hours.
                </p>
              ) : null}
              {preview.diagnostics.startedAtOnlyCount > 0 ? (
                <p className="text-muted-foreground mb-3 text-sm">
                  {preview.diagnostics.startedAtOnlyCount} visits have a start time and no scheduled
                  time, so they were left out of the window.
                </p>
              ) : null}

              {step === 0 ? (
                <section className="space-y-3">
                  {!unrestricted ? (
                    <p className="text-muted-foreground text-sm">
                      Marking providers is practice-wide. Ask someone with practice-wide access to
                      confirm this step.
                    </p>
                  ) : null}
                  {preview.providerCandidates.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No staffed appointments in the window, so no provider candidates.
                    </p>
                  ) : (
                    preview.providerCandidates.map((candidate) => (
                      <label key={candidate.slug} className="flex items-start gap-3 text-sm">
                        <Checkbox
                          checked={candidate.isProvider || confirmSlugs.has(candidate.slug)}
                          disabled={!unrestricted || candidate.isProvider}
                          onCheckedChange={(value) => {
                            setConfirmSlugs((prev) => {
                              const next = new Set(prev)
                              if (value === true) next.add(candidate.slug)
                              else next.delete(candidate.slug)
                              return next
                            })
                          }}
                        />
                        <span>
                          <span className="font-medium">{candidate.name ?? candidate.slug}</span>
                          {candidate.title != null ? (
                            <span className="text-muted-foreground"> · {candidate.title}</span>
                          ) : null}
                          <span className="text-muted-foreground block text-xs">
                            {candidate.visitCount} visits in {candidate.weeksObserved} weeks
                            {candidate.locationNames.length > 0
                              ? ` · ${candidate.locationNames.join(', ')}`
                              : ''}
                            {candidate.isProvider ? ' · already a provider' : ''}
                          </span>
                        </span>
                      </label>
                    ))
                  )}
                </section>
              ) : null}

              {step === 1 ? (
                <section className="space-y-6">
                  {preview.locations.map((loc) => {
                    const draft = locationDrafts[loc.locationSlug]
                    return (
                      <div key={loc.locationSlug} className="space-y-3 rounded-md border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-medium">{loc.locationName}</h3>
                          <div className="flex flex-wrap gap-2">
                            <Select
                              value={draft?.hoursAction ?? loc.hoursAction}
                              onValueChange={(value) =>
                                setLocationDrafts((prev) => ({
                                  ...prev,
                                  [loc.locationSlug]: {
                                    ...prev[loc.locationSlug]!,
                                    hoursAction: value as RptSuggestionSetupAction,
                                  },
                                }))
                              }
                            >
                              <SelectTrigger className="w-40" aria-label={`Hours action for ${loc.locationName}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="skip">Skip hours</SelectItem>
                                <SelectItem value="replace">Replace hours</SelectItem>
                              </SelectContent>
                            </Select>
                            <Select
                              value={draft?.scheduleAction ?? loc.scheduleAction}
                              onValueChange={(value) =>
                                setLocationDrafts((prev) => ({
                                  ...prev,
                                  [loc.locationSlug]: {
                                    ...prev[loc.locationSlug]!,
                                    scheduleAction: value as RptSuggestionSetupAction,
                                  },
                                }))
                              }
                            >
                              <SelectTrigger className="w-44" aria-label={`Schedule action for ${loc.locationName}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="skip">Skip schedule</SelectItem>
                                <SelectItem value="replace">Replace schedule</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="grid gap-2">
                          <Label>Time zone</Label>
                          <Select
                            value={draft?.timeZone ?? loc.timeZone}
                            onValueChange={(value) => {
                              const timeZone = value as UsTimeZoneId
                              setTzOverrides((prev) => ({ ...prev, [loc.locationSlug]: timeZone }))
                              setLocationDrafts((prev) => ({
                                ...prev,
                                [loc.locationSlug]: { ...prev[loc.locationSlug]!, timeZone },
                              }))
                            }}
                          >
                            <SelectTrigger aria-label={`Time zone for ${loc.locationName}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {US_TIME_ZONES.map((zone) => (
                                <SelectItem key={zone.id} value={zone.id}>
                                  {zone.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <p className="text-muted-foreground text-xs">
                            {loc.timeZoneSource === 'fallback'
                              ? 'Using Central because this site has no stored time zone.'
                              : loc.timeZoneSource === 'override'
                                ? 'Using the time zone you selected for this preview.'
                                : 'Using the time zone stored on the location.'}{' '}
                            {clockCopy(loc.clockSources, loc.mixedChannel)}
                          </p>
                        </div>
                        <div className="grid gap-2 text-sm">
                          <p className="text-muted-foreground text-xs">
                            Window {loc.windowStart} to {loc.windowEnd}
                          </p>
                          {loc.weekdayWindows.map((window) => (
                            <div key={window.dayOfWeek}>
                              {window.closesAt == null
                                ? `${dayLabel(window.dayOfWeek)} ${formatClinicTime(window.opensAt)} counted, not written (no close time) (${window.weeksObserved} of 12 weeks)`
                                : `${dayLabel(window.dayOfWeek)} ${formatClinicTime(window.opensAt)}–${formatClinicTime(window.closesAt)} (${window.weeksObserved} of 12 weeks)`}
                            </div>
                          ))}
                          {loc.weekdayWindows.length === 0 ? (
                            <p className="text-muted-foreground">No weekday cleared the 4-of-12 floor.</p>
                          ) : null}
                        </div>
                        {loc.existingWindowsThatWouldChange.length > 0 ? (
                          <p className="text-muted-foreground text-xs">
                            Replace would change existing windows:{' '}
                            {loc.existingWindowsThatWouldChange
                              .map(
                                (w) =>
                                  `${dayLabel(w.dayOfWeek)} ${formatClinicTime(w.opensAt)}–${formatClinicTime(w.closesAt)}`,
                              )
                              .join('; ')}
                            . Other existing days (for example Saturday or a lunch split the guess
                            did not touch) stay.
                          </p>
                        ) : null}
                        <p className="text-sm">
                          Opened on:{' '}
                          {draft?.openedOn ?? loc.proposedOpenedOn ?? 'none observed'}
                          {loc.storedOpenedOn != null ? ` (stored ${loc.storedOpenedOn})` : ''}
                        </p>
                        <p className="text-sm">
                          Schedule:{' '}
                          {OPERATING_SCHEDULES.find((s) => s.key === draft?.operatingSchedule)?.name ??
                            '—'}
                          {loc.storedOperatingSchedule != null
                            ? ` (stored ${loc.storedOperatingSchedule})`
                            : ''}
                        </p>
                      </div>
                    )
                  })}
                </section>
              ) : null}

              {step === 2 ? (
                <section className="space-y-3">
                  {!unrestricted ? (
                    <p className="text-muted-foreground text-sm">
                      Appointment-type maps are practice-wide. This step is disabled for unit-scoped
                      access.
                    </p>
                  ) : null}
                  {preview.appointmentTypes.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No appointment types harvested yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-[minmax(12rem,1fr)_4.5rem_11rem_7.5rem] items-center gap-x-3 gap-y-2 text-sm">
                      <span className="text-muted-foreground text-xs font-medium">Clinic type</span>
                      <span className="text-muted-foreground text-xs font-medium">Visits</span>
                      <span className="text-muted-foreground text-xs font-medium">Quiver type</span>
                      <span className="text-muted-foreground text-xs font-medium">Apply</span>
                      {preview.appointmentTypes.map((type) => {
                        const draft = typeDrafts[type.slug]
                        return (
                          <div key={type.slug} className="col-span-4 grid grid-cols-subgrid items-center">
                            <span className="truncate font-medium" title={type.name}>
                              {type.name}
                            </span>
                            <span className="text-muted-foreground text-xs tabular-nums">
                              {type.visitCount}
                            </span>
                            <Select
                              value={draft?.quiverAppointmentTypeKey ?? UNMAPPED}
                              disabled={!unrestricted}
                              onValueChange={(value) =>
                                setTypeDrafts((prev) => ({
                                  ...prev,
                                  [type.slug]: {
                                    action: 'replace',
                                    quiverAppointmentTypeKey:
                                      value === UNMAPPED ? null : (value as QuiverAppointmentTypeKey),
                                  },
                                }))
                              }
                            >
                              <SelectTrigger className="w-full" aria-label={`Quiver type for ${type.name}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                                {QUIVER_APPOINTMENT_TYPES.map((option) => (
                                  <SelectItem key={option.key} value={option.key}>
                                    {option.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Select
                              value={draft?.action ?? type.action}
                              disabled={!unrestricted}
                              onValueChange={(value) =>
                                setTypeDrafts((prev) => ({
                                  ...prev,
                                  [type.slug]: {
                                    ...prev[type.slug]!,
                                    action: value as RptSuggestionSetupAction,
                                  },
                                }))
                              }
                            >
                              <SelectTrigger className="w-full" aria-label={`Action for ${type.name}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="skip">Skip</SelectItem>
                                <SelectItem value="replace">Replace</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>
              ) : null}

              {step === 3 ? (
                <section className="space-y-3">
                  {preview.assignments.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No provider × location envelopes cleared the weekday floor.
                    </p>
                  ) : visibleAssignments.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No weekly hours for the providers you kept on the Providers step.
                    </p>
                  ) : (
                    visibleAssignments.map((row) => {
                      const key = assignmentKey(row.providerSlug, row.locationSlug)
                      const draft = assignmentDrafts[key]
                      return (
                        <div key={key} className="space-y-2 rounded-md border p-3 text-sm">
                          <label className="flex items-start gap-3">
                            <Checkbox
                              checked={draft?.selected ?? false}
                              onCheckedChange={(value) =>
                                setAssignmentDrafts((prev) => ({
                                  ...prev,
                                  [key]: { ...prev[key]!, selected: value === true },
                                }))
                              }
                            />
                            <span>
                              <span className="font-medium">{row.providerName ?? row.providerSlug}</span>
                              {' at '}
                              {row.locationName}
                              {row.belowFloor ? ' · below 2.0h floor' : ''}
                              {row.existingAssignmentSlug != null ? ' · already assigned' : ''}
                            </span>
                          </label>
                          <div className="text-muted-foreground pl-7 text-xs">
                            {row.weekdayWindows
                              .map(
                                (w) =>
                                  `${dayLabel(w.dayOfWeek)} ${formatClinicTime(w.opensAt)}–${formatClinicTime(w.closesAt)}`,
                              )
                              .join(' · ')}
                          </div>
                          <div className="grid grid-cols-3 gap-2 pl-7">
                            <div className="grid gap-1">
                              <Label>Weekly hours</Label>
                              <Input
                                type="number"
                                step="0.5"
                                value={draft?.weeklyHours ?? String(row.weeklyHours)}
                                onChange={(event) =>
                                  setAssignmentDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...prev[key]!, weeklyHours: event.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div className="grid gap-1">
                              <Label>Effective start</Label>
                              <Input
                                type="date"
                                value={draft?.effectiveStart ?? row.effectiveStart}
                                onChange={(event) =>
                                  setAssignmentDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...prev[key]!, effectiveStart: event.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div className="grid gap-1">
                              <Label>Existing row</Label>
                              <Select
                                value={draft?.action ?? row.action}
                                onValueChange={(value) =>
                                  setAssignmentDrafts((prev) => ({
                                    ...prev,
                                    [key]: { ...prev[key]!, action: value as RptSuggestionSetupAction },
                                  }))
                                }
                              >
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="skip">Skip</SelectItem>
                                  <SelectItem value="replace">Replace</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </div>
                      )
                    })
                  )}
                </section>
              ) : null}
            </>
          )}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={step === 0}
              onClick={() => setStep((current) => Math.max(0, current - 1))}
            >
              Back
            </Button>
            {step < STEPS.length - 1 ? (
              <Button
                type="button"
                disabled={noEligibleVisits || applied}
                onClick={() => setStep((current) => current + 1)}
              >
                Next
              </Button>
            ) : (
              <Button
                type="button"
                disabled={
                  applyMutation.isPending ||
                  previewQuery.isLoading ||
                  previewQuery.isError ||
                  noEligibleVisits ||
                  applied
                }
                onClick={() => void handleApply()}
              >
                {applyMutation.isPending ? 'Applying…' : 'Apply setup'}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
