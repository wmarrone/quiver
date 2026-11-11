import { Field, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Switch } from '@quiver/core-ui/components/ui/switch'

const HORIZONS = [6, 13, 24, 36, 84] as const

export function KpiHistoryFilters({
  horizon,
  onHorizon,
  customMonths,
  onCustomMonths,
  includeCurrent,
  onIncludeCurrent,
  indicator,
  onIndicator,
  domain,
  onDomain,
  domains,
}: {
  horizon: string
  onHorizon: (value: string) => void
  customMonths: string
  onCustomMonths: (value: string) => void
  includeCurrent: boolean
  onIncludeCurrent: (value: boolean) => void
  indicator: string
  onIndicator: (value: string) => void
  domain: string
  onDomain: (value: string) => void
  domains: readonly string[]
}) {
  return (
    <div className="flex flex-wrap items-end gap-4">
      <div className="flex flex-col gap-1">
        <Label htmlFor="kpi-history-horizon">Months</Label>
        <Select value={horizon} onValueChange={(value) => onHorizon(value)}>
          <SelectTrigger id="kpi-history-horizon" aria-label="History horizon" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HORIZONS.map((count) => (
              <SelectItem key={count} value={String(count)}>
                {count}
              </SelectItem>
            ))}
            <SelectItem value="all">All available</SelectItem>
            <SelectItem value="custom">Custom</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {horizon === 'custom' ? (
        <div className="flex flex-col gap-1">
          <Label htmlFor="kpi-history-custom-months">Custom months</Label>
          <Input
            id="kpi-history-custom-months"
            aria-label="Custom month count"
            type="number"
            min={1}
            max={240}
            className="w-28"
            value={customMonths}
            onChange={(event) => onCustomMonths(event.target.value)}
          />
        </div>
      ) : null}
      <Field orientation="horizontal" className="w-auto">
        <Switch
          id="kpi-history-current-month"
          checked={includeCurrent}
          onCheckedChange={onIncludeCurrent}
          aria-label="Include current month"
        />
        <FieldLabel htmlFor="kpi-history-current-month">Include current month</FieldLabel>
      </Field>
      <div className="flex flex-col gap-1">
        <Label htmlFor="kpi-history-indicator">Indicator class</Label>
        <Select value={indicator} onValueChange={(value) => onIndicator(value)}>
          <SelectTrigger id="kpi-history-indicator" aria-label="Indicator class" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="leading">Leading</SelectItem>
            <SelectItem value="lagging">Lagging</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="kpi-history-domain">Domain</Label>
        <Select value={domain} onValueChange={(value) => onDomain(value)}>
          <SelectTrigger id="kpi-history-domain" aria-label="Domain" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {domains.map((name) => (
              <SelectItem key={name} value={name}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
