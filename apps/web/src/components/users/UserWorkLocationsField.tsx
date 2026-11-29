import type { UserWorkLocationOption } from '@quiver/types'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Field, FieldDescription, FieldLabel } from '@quiver/core-ui/components/ui/field'

type UserWorkLocationsFieldProps = {
  locationOptions: UserWorkLocationOption[]
  value: number[]
  onChange: (ids: number[]) => void
}

export function UserWorkLocationsField({
  locationOptions,
  value,
  onChange,
}: UserWorkLocationsFieldProps) {
  const assignable = locationOptions.filter((l) => l.deactivatedAt == null)

  return (
    <Field className="min-h-0">
      <FieldLabel>Work locations</FieldLabel>
      <FieldDescription>
        Where they work. Does not grant IWMS, planner, or reporting access.
      </FieldDescription>
      <div className="mt-2 flex max-h-64 min-h-40 flex-col gap-2 overflow-y-auto rounded-md border p-3">
        {assignable.length === 0 ? (
          <p className="text-muted-foreground text-sm">No active locations yet.</p>
        ) : (
          assignable.map((loc) => {
            const checked = value.includes(loc.id)
            return (
              <label key={loc.id} className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={checked}
                  onCheckedChange={(v) => {
                    const on = v === true
                    if (on) {
                      onChange([...value, loc.id])
                    } else {
                      onChange(value.filter((id) => id !== loc.id))
                    }
                  }}
                />
                <span>{loc.name}</span>
              </label>
            )
          })
        )}
      </div>
    </Field>
  )
}
