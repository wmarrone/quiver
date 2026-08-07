import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'

type PasteStepProps = {
  value: string
  onChange: (value: string) => void
  onNext: () => void
  error?: string | null
}

export function PasteStep({ value, onChange, onNext, error }: PasteStepProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-2">
        <Label htmlFor="import-paste">Paste spreadsheet rows</Label>
        <p className="text-muted-foreground text-sm">
          Copy cells from Excel or Sheets (including the header row) and paste here as TSV.
        </p>
        <Textarea
          id="import-paste"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={'name\ttype\tcity\tstate\nMain Clinic\tphysical\tAustin\tTX'}
          className="min-h-48 font-mono text-sm"
          spellCheck={false}
        />
        {error != null && error.length > 0 ? (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex justify-end">
        <Button type="button" onClick={onNext} disabled={value.trim().length === 0}>
          Next
        </Button>
      </div>
    </div>
  )
}
