import { Link } from 'react-router-dom'
import { useQuestionnairesList } from '@/hooks/useQuestionnaires'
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

export default function AdminQuestionnairesListRoute() {
  const { data, isLoading, error } = useQuestionnairesList()

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Questionnaire catalog</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Platform-authored questionnaires — view versions, run test responses, inspect stored
            answers and scores.
          </p>
        </div>
      </div>

      {isLoading && <p className="text-muted-foreground text-sm">Loading…</p>}
      {error != null && (
        <p className="text-destructive text-sm">
          Unable to load catalog. Operator access required.
        </p>
      )}

      {data != null && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Title</TableHead>
              <TableHead>Slug</TableHead>
              <TableHead>Version</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>PHI</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((item) => (
              <TableRow key={`${item.slug}-${item.version}`}>
                <TableCell className="font-medium">{item.title}</TableCell>
                <TableCell className="font-mono text-xs">{item.slug}</TableCell>
                <TableCell>{item.version}</TableCell>
                <TableCell>
                  <Badge variant={item.status === 'published' ? 'default' : 'secondary'}>
                    {item.status}
                  </Badge>
                </TableCell>
                <TableCell>{item.isPhi ? 'Yes' : 'No'}</TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="link" asChild>
                      <Link to={`/admin/questionnaires/${item.slug}/responses`}>Responses</Link>
                    </Button>
                    <Button variant="link" asChild>
                      <Link to={`/admin/questionnaires/${item.slug}/${item.version}`}>Open</Link>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  )
}
