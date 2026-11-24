import type { NoahReadableCell, NoahReadableSection } from '@quiver/types'
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

type TableSection = Extract<NoahReadableSection, { kind: 'table' }>

export function NoahReadableCellText({ cell }: { cell: NoahReadableCell }) {
  switch (cell.kind) {
    case 'empty':
      return <span className="text-muted-foreground">—</span>
    case 'text':
      return (
        <>
          <span className="whitespace-pre-wrap">{cell.text}</span>
          {cell.shortened === true ? (
            <span className="text-muted-foreground ml-1 text-xs">(shortened)</span>
          ) : null}
        </>
      )
    case 'level':
      return (
        <>
          <span>{cell.text}</span>
          <span className="text-muted-foreground ml-1 text-xs">
            {cell.unit.kind === 'recorded'
              ? cell.unit.text
              : cell.unit.kind === 'missing'
                ? 'Unit missing'
                : `${cell.unit.text} Unit unrecognized`}
          </span>
        </>
      )
  }
}

export function NoahReadableTable({ section }: { section: TableSection }) {
  return (
    <div className="flex flex-col gap-1">
      <Table>
        <TableCaption className="caption-top text-left font-medium">{section.title}</TableCaption>
        <TableHeader>
          <TableRow>
            {section.columns.map((column) => (
              <TableHead key={column.id} scope="col">
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {section.rows.map((row, rowIndex) => (
            <TableRow key={rowIndex}>
              {section.columns.map((column, columnIndex) => (
                <TableCell key={column.id}>
                  <NoahReadableCellText cell={row[columnIndex] ?? { kind: 'empty' }} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {section.truncated != null ? (
        <p className="text-muted-foreground text-xs">
          Showing {section.truncated.shown} of {section.truncated.total} rows.
        </p>
      ) : null}
    </div>
  )
}
