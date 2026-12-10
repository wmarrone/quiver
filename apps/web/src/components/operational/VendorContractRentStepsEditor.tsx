import type { RentStepDraft } from '@/components/operational/vendorContractRentStepDrafts'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'

const MAX_RENT_STEPS = 20

export function VendorContractRentStepsEditor({
  steps,
  onChange,
  typeNote,
  frequencyNote,
}: {
  steps: RentStepDraft[]
  onChange: (steps: RentStepDraft[]) => void
  typeNote: string | null
  frequencyNote: string | null
}) {
  function update(key: string, patch: Partial<RentStepDraft>) {
    onChange(steps.map((step) => (step.key === key ? { ...step, ...patch } : step)))
  }
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <Label>Rent steps</Label>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={steps.length >= MAX_RENT_STEPS}
          onClick={() =>
            onChange([
              ...steps,
              { key: `new-${steps.length}-${Date.now()}`, effectiveDate: '', amount: '', note: '' },
            ])
          }
        >
          Add rent step
        </Button>
      </div>
      {typeNote != null ? (
        <p className="text-sm" role="status">
          {typeNote}
        </p>
      ) : null}
      {frequencyNote != null ? (
        <p className="text-sm" role="status">
          {frequencyNote}
        </p>
      ) : null}
      {steps.map((step) => (
        <div key={step.key} className="grid gap-2 sm:grid-cols-4">
          <Input
            aria-label="Rent step date"
            type="date"
            value={step.effectiveDate}
            onChange={(event) => update(step.key, { effectiveDate: event.target.value })}
          />
          <Input
            aria-label="Rent step amount"
            inputMode="decimal"
            value={step.amount}
            onChange={(event) => update(step.key, { amount: event.target.value })}
          />
          <Input
            aria-label="Rent step note"
            value={step.note}
            onChange={(event) => update(step.key, { note: event.target.value })}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => onChange(steps.filter((row) => row.key !== step.key))}
          >
            Remove
          </Button>
        </div>
      ))}
    </div>
  )
}
