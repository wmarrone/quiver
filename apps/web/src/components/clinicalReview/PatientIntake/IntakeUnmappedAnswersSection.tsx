import type { IntakeUnmappedAnswer } from '@quiver/types'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

type IntakeUnmappedAnswersSectionProps = {
  unmappedAnswers: readonly IntakeUnmappedAnswer[]
}

export function IntakeUnmappedAnswersSection({
  unmappedAnswers,
}: IntakeUnmappedAnswersSectionProps) {
  if (unmappedAnswers.length === 0) return null

  return (
    <details className="rounded-md border px-3 py-2">
      <summary className="cursor-pointer text-sm font-medium">
        Additional imported answers ({unmappedAnswers.length})
      </summary>
      <div className="mt-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-1/2">Source question</TableHead>
              <TableHead>Submitted value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {unmappedAnswers.map((item) => (
              <TableRow key={item.sourceKey}>
                <TableCell>
                  <div className="font-medium">{item.sourceLabel ?? item.sourceKey}</div>
                  <div className="text-muted-foreground font-mono text-xs">{item.sourceKey}</div>
                </TableCell>
                <TableCell className="whitespace-pre-wrap">{item.rawValue}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </details>
  )
}
