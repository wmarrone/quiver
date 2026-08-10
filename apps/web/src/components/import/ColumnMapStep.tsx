import type { ColumnMapping, ImportFieldConfig } from '@/components/import/types'
import { Button } from '@quiver/core-ui/components/ui/button'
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

const IGNORE = '__ignore__'

type ColumnMapStepProps = {
  headers: string[]
  sampleRow?: Record<string, string>
  fields: ImportFieldConfig[]
  mapping: ColumnMapping
  onChange: (mapping: ColumnMapping) => void
  onBack: () => void
  onNext: () => void
  error?: string | null
}

export function ColumnMapStep({
  headers,
  sampleRow,
  fields,
  mapping,
  onChange,
  onBack,
  onNext,
  error,
}: ColumnMapStepProps) {
  const usedKeys = new Set(mapping.filter((k): k is string => k != null))

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-1">
        <Label>Map columns</Label>
        <p className="text-muted-foreground text-sm">
          Match each pasted column to an import field, or ignore it.
        </p>
      </div>

      <div className="overflow-x-auto rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Pasted header</TableHead>
              <TableHead>Sample</TableHead>
              <TableHead>Maps to</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {headers.map((header, i) => {
              const current = mapping[i] ?? null
              return (
                <TableRow key={`${header}-${i}`}>
                  <TableCell className="font-medium">{header}</TableCell>
                  <TableCell className="text-muted-foreground max-w-48 truncate font-mono text-xs">
                    {sampleRow?.[header] ?? ''}
                  </TableCell>
                  <TableCell>
                    <Select
                      value={current ?? IGNORE}
                      onValueChange={(v) => {
                        const next = [...mapping]
                        next[i] = v === IGNORE ? null : v
                        onChange(next)
                      }}
                    >
                      <SelectTrigger className="w-full min-w-48 sm:w-56">
                        <SelectValue placeholder="Ignore" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={IGNORE}>Ignore</SelectItem>
                        {fields.map((f) => {
                          const taken = usedKeys.has(f.key) && current !== f.key
                          return (
                            <SelectItem key={f.key} value={f.key} disabled={taken}>
                              {f.label}
                              {f.required ? ' *' : ''}
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {error != null && error.length > 0 ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      <div className="flex justify-between gap-2">
        <Button type="button" variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button type="button" onClick={onNext}>
          Next
        </Button>
      </div>
    </div>
  )
}
