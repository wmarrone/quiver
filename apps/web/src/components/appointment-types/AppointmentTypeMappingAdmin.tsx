import {
  useCdrAppointmentTypeMappingsQuery,
  usePatchCdrAppointmentTypeMappingMutation,
} from '@/hooks/useCdrAppointmentTypeMappings'
import {
  RptPatientCohortRefreshCard,
  usePatientCohortFullRefresh,
} from '@/components/reporting/RptPatientCohortRefreshCard'
import type { PayerChannelKey, QuiverAppointmentTypeKey } from '@quiver/types'
import { PAYER_CHANNELS, QUIVER_APPOINTMENT_TYPES } from '@quiver/types'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'

const UNMAPPED = '__unmapped__'

function quiverTypeLabel(key: QuiverAppointmentTypeKey | null): string {
  if (key == null) {
    return 'Unmapped'
  }
  return QUIVER_APPOINTMENT_TYPES.find((t) => t.key === key)?.name ?? key
}

function payerChannelLabel(key: PayerChannelKey | null): string {
  if (key == null) {
    return 'Unmapped'
  }
  return PAYER_CHANNELS.find((c) => c.key === key)?.name ?? key
}

export function AppointmentTypeMappingAdmin() {
  const listQuery = useCdrAppointmentTypeMappingsQuery()
  const patchMutation = usePatchCdrAppointmentTypeMappingMutation()
  const {
    refreshFromEarliestData,
    isPending: refreshPending,
    rebuildRange,
  } = usePatientCohortFullRefresh()
  const [refreshPromptOpen, setRefreshPromptOpen] = useState(false)
  const [lastMappedTypeName, setLastMappedTypeName] = useState<string | null>(null)

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError || listQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load appointment types.
      </p>
    )
  }

  const { types, mappedCount, totalCount } = listQuery.data

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Appointment type mapping</CardTitle>
          <CardDescription>
            Map clinic EHR appointment types to standardized Quiver categories and optional TPA vs
            private-pay channels. Used for VCP patient cohort calculations and opportunity splits.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">
              {mappedCount} of {totalCount} mapped
            </Badge>
          </div>
          {types.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No appointment types harvested yet. Run an EHR sync to import clinic appointment
              types.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Clinic type</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Quiver type</TableHead>
                  <TableHead>Payer channel</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {types.map((type) => (
                  <TableRow key={type.slug}>
                    <TableCell className="font-medium">{type.name}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {type.defaultDurationSeconds != null
                        ? `${Math.round(type.defaultDurationSeconds / 60)} min`
                        : '—'}
                    </TableCell>
                    <TableCell>
                      <Select
                        value={type.quiverAppointmentTypeKey ?? UNMAPPED}
                        disabled={patchMutation.isPending}
                        onValueChange={(value) => {
                          const quiverAppointmentTypeKey =
                            value === UNMAPPED ? null : (value as QuiverAppointmentTypeKey)
                          patchMutation.mutate(
                            { slug: type.slug, quiverAppointmentTypeKey },
                            {
                              onSuccess: () => {
                                toast.success(`Mapped ${type.name}`)
                                setLastMappedTypeName(type.name)
                                setRefreshPromptOpen(true)
                              },
                              onError: () => toast.error(`Failed to map ${type.name}`),
                            },
                          )
                        }}
                      >
                        <SelectTrigger className="w-[180px]">
                          <SelectValue>
                            {quiverTypeLabel(type.quiverAppointmentTypeKey)}
                          </SelectValue>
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
                    </TableCell>
                    <TableCell>
                      <Select
                        value={type.payerChannel ?? UNMAPPED}
                        disabled={patchMutation.isPending}
                        onValueChange={(value) => {
                          const payerChannel =
                            value === UNMAPPED ? null : (value as PayerChannelKey)
                          patchMutation.mutate(
                            { slug: type.slug, payerChannel },
                            {
                              onSuccess: () => {
                                toast.success(`Updated payer channel for ${type.name}`)
                              },
                              onError: () =>
                                toast.error(`Failed to update payer channel for ${type.name}`),
                            },
                          )
                        }}
                      >
                        <SelectTrigger className="w-[160px]">
                          <SelectValue>{payerChannelLabel(type.payerChannel)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                          {PAYER_CHANNELS.map((option) => (
                            <SelectItem key={option.key} value={option.key}>
                              {option.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <RptPatientCohortRefreshCard />

      <AlertDialog open={refreshPromptOpen} onOpenChange={setRefreshPromptOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Refresh patient cohort data?</AlertDialogTitle>
            <AlertDialogDescription>
              {lastMappedTypeName != null ? (
                <>
                  You updated the mapping for <strong>{lastMappedTypeName}</strong>. VCP cohort
                  metrics may be stale until cached monthly membership is recomputed.
                </>
              ) : (
                <>
                  Appointment mapping changed. VCP cohort metrics may be stale until cached monthly
                  membership is recomputed.
                </>
              )}{' '}
              {rebuildRange?.earliestDataMonth != null ? (
                <>
                  Refresh cohort data from {rebuildRange.earliestDataMonth} (earliest hearing-test
                  data) through {rebuildRange.to} now?
                </>
              ) : (
                <>Refresh cohort data from earliest available data through the current month now?</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={refreshPending}>Not now</AlertDialogCancel>
            <Button
              type="button"
              disabled={refreshPending}
              onClick={() => {
                void refreshFromEarliestData().then((ok) => {
                  if (ok) {
                    setRefreshPromptOpen(false)
                  }
                })
              }}
            >
              {refreshPending ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Refreshing…
                </>
              ) : (
                'Refresh from earliest data'
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
