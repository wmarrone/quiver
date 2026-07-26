import { Link } from 'react-router-dom'
import { useOperatorDocsList } from '@/hooks/useOperatorDocs'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

export default function AdminDocsListRoute() {
  const { data, isLoading, error } = useOperatorDocsList()

  const groups = data?.groups ?? []
  const items = data?.items ?? []

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Documentation</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Platform architecture and operations docs for Quiver staff. Content is served from the API
          and gated to platform operators.
        </p>
      </div>

      {isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {error != null && (
        <p className="text-destructive text-sm">
          Unable to load documentation. Operator access required.
        </p>
      )}

      {data != null &&
        groups.map((group) => {
          const groupItems = items.filter((i) => i.group === group.key)
          if (groupItems.length === 0) return null
          return (
            <section key={group.key} className="space-y-3">
              <h2 className="text-lg font-semibold tracking-tight">{group.label}</h2>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Slug</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groupItems.map((item) => (
                    <TableRow key={item.slug}>
                      <TableCell className="font-medium">{item.title}</TableCell>
                      <TableCell className="font-mono text-xs">{item.slug}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="link" asChild>
                          <Link to={`/admin/docs/${item.slug}`}>Open</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          )
        })}
    </div>
  )
}
