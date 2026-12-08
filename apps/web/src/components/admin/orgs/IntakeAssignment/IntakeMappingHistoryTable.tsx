import { formatDateTime } from '@/lib/format'
import type { IntakeMappingVersionSummary } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'

type IntakeMappingHistoryTableProps = {
  versions: readonly IntakeMappingVersionSummary[]
  activeVersionNumber: number | null
}

export function IntakeMappingHistoryTable({
  versions,
  activeVersionNumber,
}: IntakeMappingHistoryTableProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle asChild>
          <h3>Mapping version history</h3>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {versions.length === 0 ? (
          <p className="text-muted-foreground text-sm">No mapping versions saved yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-xs uppercase">
                  <th className="py-2 pr-4 font-medium">Version</th>
                  <th className="py-2 pr-4 font-medium">Template</th>
                  <th className="py-2 pr-4 font-medium">Concepts mapped</th>
                  <th className="py-2 pr-4 font-medium">Consents mapped</th>
                  <th className="py-2 pr-4 font-medium">Schema fingerprint</th>
                  <th className="py-2 font-medium">Saved</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {versions.map((ver) => (
                  <tr key={ver.slug}>
                    <td className="py-2 pr-4 font-medium">
                      v{ver.versionNumber}{' '}
                      {activeVersionNumber === ver.versionNumber ? (
                        <Badge variant="secondary">Active</Badge>
                      ) : null}
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs">
                      {ver.definitionSlug} v{ver.definitionVersion}
                    </td>
                    <td className="py-2 pr-4 tabular-nums">{ver.conceptMappings.length}</td>
                    <td className="py-2 pr-4 tabular-nums">{ver.consentMappings.length}</td>
                    <td className="py-2 pr-4 font-mono text-xs">
                      {ver.sourceSchemaFingerprint.slice(0, 12)}…
                    </td>
                    <td className="whitespace-nowrap py-2">{formatDateTime(ver.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
