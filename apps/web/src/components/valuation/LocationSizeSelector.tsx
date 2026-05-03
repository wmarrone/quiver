import { useValuationLocation } from '@/contexts/ValuationLocationContext'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Input } from '@quiver/core-ui/components/ui/input'
import type { LocationSize } from '@quiver/types'

export function LocationSizeSelector() {
  const { locationSize, locationCount, setLocationSize, setLocationCount } = useValuationLocation()

  return (
    <div className="flex flex-wrap items-end gap-4">
      <div className="space-y-2">
        <Label htmlFor="valuation-location-size">Location size</Label>
        <Select value={locationSize} onValueChange={(v) => setLocationSize(v as LocationSize)}>
          <SelectTrigger id="valuation-location-size" className="w-[140px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="small">Small</SelectItem>
            <SelectItem value="large">Large</SelectItem>
            <SelectItem value="multi">Multi</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {locationSize === 'multi' ? (
        <div className="space-y-2">
          <Label htmlFor="valuation-location-count">Location count</Label>
          <Input
            id="valuation-location-count"
            type="number"
            min={1}
            className="w-28"
            value={locationCount}
            onChange={(e) => {
              const n = Number.parseInt(e.target.value, 10)
              if (Number.isFinite(n) && n > 0) setLocationCount(n)
            }}
            onBlur={(e) => {
              const n = Number.parseInt(e.target.value, 10)
              if (!Number.isFinite(n) || n < 1) setLocationCount(1)
            }}
          />
        </div>
      ) : null}
    </div>
  )
}
