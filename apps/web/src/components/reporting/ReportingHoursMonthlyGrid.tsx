import {
  usePutRptLocationMonthlyHoursMutation,
  useRecomputeRptLocationMonthlyHoursMutation,
} from '@/hooks/useRptProviderHours'
import {
  isMonthCellEditable,
  MONTH_LABELS,
  openingDescription,
  yearsForLocationOpening,
} from '@/components/reporting/reportingHoursGridUtils'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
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
import type {
  LocationResponse,
  RptLocationMonthlyHoursCell,
  RptLocationOpeningContext,
} from '@quiver/types'
import { useMemo } from 'react'

type ReportingHoursMonthlyGridProps = {
  locations: readonly LocationResponse[]
  openingContext: readonly RptLocationOpeningContext[]
  cells: readonly RptLocationMonthlyHoursCell[]
  selectedLocationSlug: string
  onSelectedLocationSlugChange: (slug: string) => void
  isLoading?: boolean
}

export function ReportingHoursMonthlyGrid({
  locations,
  openingContext,
  cells,
  selectedLocationSlug,
  onSelectedLocationSlugChange,
  isLoading = false,
}: ReportingHoursMonthlyGridProps) {
  const putMonthlyHours = usePutRptLocationMonthlyHoursMutation()
  const recomputeMonthlyHours = useRecomputeRptLocationMonthlyHoursMutation()

  const selectedContext = useMemo(
    () => openingContext.find((context) => context.locationSlug === selectedLocationSlug) ?? null,
    [openingContext, selectedLocationSlug],
  )

  const years = useMemo(
    () => yearsForLocationOpening(selectedContext?.effectiveOpenedOn ?? null),
    [selectedContext?.effectiveOpenedOn],
  )

  const cellsByKey = useMemo(() => {
    const map = new Map<string, RptLocationMonthlyHoursCell>()
    for (const cell of cells) {
      if (cell.locationSlug !== selectedLocationSlug) {
        continue
      }
      map.set(`${cell.year}-${cell.month}`, cell)
    }
    return map
  }, [cells, selectedLocationSlug])

  const openingCopy = selectedContext != null ? openingDescription(selectedContext) : null
  const recomputeRange = useMemo(() => {
    if (years.length === 0) {
      return null
    }
    const startYear = years[years.length - 1]!
    const endYear = years[0]!
    return {
      from: `${startYear}-01`,
      to: `${endYear}-12`,
    }
  }, [years])

  if (locations.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        Add a location before configuring monthly provider hours.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid max-w-md gap-2">
        <Label htmlFor="monthly-location">Location</Label>
        <Select value={selectedLocationSlug} onValueChange={onSelectedLocationSlugChange}>
          <SelectTrigger id="monthly-location">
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          {openingCopy ? (
            <p className="text-muted-foreground text-sm">{openingCopy}</p>
          ) : (
            <p className="text-muted-foreground text-sm">
              Set an opening date on the location, or sync appointments, to unlock earlier months.
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            recomputeMonthlyHours.isPending ||
            recomputeRange == null ||
            selectedLocationSlug.length === 0
          }
          onClick={() => {
            if (recomputeRange == null) {
              return
            }
            recomputeMonthlyHours.mutate({
              locationSlug: selectedLocationSlug,
              from: recomputeRange.from,
              to: recomputeRange.to,
            })
          }}
        >
          Recompute location
        </Button>
      </div>

      <div className="overflow-x-auto">
        <Table className={isLoading ? 'opacity-70' : undefined}>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[5rem]">Year</TableHead>
              {MONTH_LABELS.map((label) => (
                <TableHead key={label} className="min-w-[4.5rem] text-center">
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {years.map((year) => (
              <TableRow key={year}>
                <TableCell className="font-medium">{year}</TableCell>
                {MONTH_LABELS.map((_, index) => {
                  const month = index + 1
                  const editable = isMonthCellEditable(
                    selectedContext?.effectiveOpenedOn ?? null,
                    year,
                    month,
                  )
                  const cell = cellsByKey.get(`${year}-${month}`)
                  if (!editable) {
                    return (
                      <TableCell key={month} className="text-muted-foreground text-center">
                        —
                      </TableCell>
                    )
                  }
                  return (
                    <TableCell key={month}>
                      <div className="flex flex-col items-center gap-1">
                        <Input
                          type="number"
                          step="1"
                          min="0"
                          className="h-8 w-[4.5rem] px-2 text-center"
                          defaultValue={cell?.hours ?? 0}
                          key={`${selectedLocationSlug}-${year}-${month}-${cell?.updatedAt ?? 'empty'}`}
                          onBlur={(event) => {
                            const next = parseFloat(event.target.value)
                            if (!Number.isFinite(next) || next === cell?.hours) {
                              return
                            }
                            void putMonthlyHours.mutateAsync({
                              locationSlug: selectedLocationSlug,
                              year,
                              month,
                              body: { hours: next },
                            })
                          }}
                        />
                        {cell?.source === 'manual' ? (
                          <Badge variant="secondary" className="text-[10px]">
                            manual
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                  )
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
