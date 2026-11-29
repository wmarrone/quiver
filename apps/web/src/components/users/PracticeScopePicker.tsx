import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import { Label } from '@quiver/core-ui/components/ui/label'

export type PracticeScopePickerProps = {
  idPrefix: string
  allPractices: boolean
  selectedSlugs: string[]
  networkPractices: { slug: string; name: string }[]
  disabled?: boolean
  onChange: (next: { allPractices: boolean; selectedSlugs: string[] }) => void
}

export function PracticeScopePicker({
  idPrefix,
  allPractices,
  selectedSlugs,
  networkPractices,
  disabled = false,
  onChange,
}: PracticeScopePickerProps) {
  function togglePractice(slug: string, checked: boolean) {
    const next = checked
      ? Array.from(new Set([...selectedSlugs, slug]))
      : selectedSlugs.filter((s) => s !== slug)
    onChange({ allPractices: false, selectedSlugs: next })
  }

  return (
    <div className="space-y-2">
      <Label>Practice scope</Label>
      <div className="flex flex-col gap-2 rounded-md border p-3">
        <label className="flex items-center gap-2 text-sm font-medium">
          <Checkbox
            id={`${idPrefix}-all`}
            checked={allPractices}
            disabled={disabled}
            onCheckedChange={(checked) => {
              onChange({
                allPractices: checked === true,
                selectedSlugs: checked === true ? [] : selectedSlugs,
              })
            }}
          />
          Entire network (all current and future practices)
        </label>
        {!allPractices ? (
          networkPractices.length === 0 ? (
            <p className="text-muted-foreground text-xs">
              This network has no active practices in its portfolio yet. Choose Entire network to
              grant network-wide scope.
            </p>
          ) : (
            <div className="ml-6 flex max-h-48 flex-col gap-1.5 overflow-y-auto pt-1">
              {networkPractices.map((p) => (
                <label key={p.slug} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    id={`${idPrefix}-practice-${p.slug}`}
                    checked={selectedSlugs.includes(p.slug)}
                    disabled={disabled}
                    onCheckedChange={(checked) => togglePractice(p.slug, checked === true)}
                  />
                  <span>{p.name}</span>
                </label>
              ))}
            </div>
          )
        ) : null}
      </div>
    </div>
  )
}
