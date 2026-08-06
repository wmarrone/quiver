import { Link, useParams } from 'react-router-dom'
import { useQuestionnairesList, useQuestionnaireResponses } from '@/hooks/useQuestionnaires'
import { formatDateTime } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

export default function AdminQuestionnaireResponsesRoute() {
  const { slug = '' } = useParams()
  const { data: catalog } = useQuestionnairesList()
  const { data, isLoading } = useQuestionnaireResponses(slug, true)

  const latest = catalog?.items
    .filter((q) => q.slug === slug)
    .sort((a, b) => b.version - a.version)[0]
  const title = latest?.title ?? data?.items[0]?.definitionTitle ?? 'Responses'

  return (
    <div className="flex w-full flex-col gap-6">
      <div>
        <Link to="/admin/questionnaires" className="text-muted-foreground text-sm hover:underline">
          ← Catalog
        </Link>
        {latest != null && (
          <Link
            to={`/admin/questionnaires/${slug}/${latest.version}`}
            className="text-muted-foreground ml-3 text-sm hover:underline"
          >
            Questionnaire detail
          </Link>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2" data-slug={slug}>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        </div>
        <p className="text-muted-foreground mt-2 text-sm">
          Responses across all versions of this questionnaire. Test responses are included and
          flagged.
        </p>
      </div>

      {isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}

      {data != null && data.items.length === 0 && (
        <p className="text-muted-foreground text-sm">No responses yet.</p>
      )}

      {data != null && data.items.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ID</TableHead>
              <TableHead>Version</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Test</TableHead>
              <TableHead>Submitted</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead className="text-right">View</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.id}</TableCell>
                <TableCell>v{row.definitionVersion}</TableCell>
                <TableCell>{row.status}</TableCell>
                <TableCell>{row.isTest ? <Badge variant="secondary">test</Badge> : '—'}</TableCell>
                <TableCell>{formatDateTime(row.submittedAt)}</TableCell>
                <TableCell>{formatDateTime(row.updatedAt)}</TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" size="sm" asChild>
                    <Link to={`/admin/questionnaires/${slug}/responses/${row.id}`}>Open</Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
