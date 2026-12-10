import { OPS_OWNER_ALL } from '@/components/operational/opsOwnerFilter'
import type { OpsOwnerFilterState } from '@/components/operational/useOpsOwnerFilter'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'

type OpsOwnerFilterProps = {
  id: string
  filter: Pick<OpsOwnerFilterState, 'value' | 'setValue' | 'options' | 'showOwnerFilter'>
}

export function OpsOwnerFilter({ id, filter }: OpsOwnerFilterProps) {
  if (!filter.showOwnerFilter) return null

  const labelId = `${id}-label`
  return (
    <div className="space-y-2">
      <Label id={labelId} htmlFor={id}>
        Owner
      </Label>
      <Select value={filter.value} onValueChange={filter.setValue}>
        <SelectTrigger id={id} aria-labelledby={labelId} className="w-full sm:w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={OPS_OWNER_ALL}>All owners</SelectItem>
          {filter.options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
