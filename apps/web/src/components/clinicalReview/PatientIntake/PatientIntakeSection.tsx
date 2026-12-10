import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { IntakeRenderTemplateRegistry } from '@quiver/types'
import {
  defaultPatientIntakeReader,
  usePatientIntake,
  type PatientIntakeChartReader,
} from '@/hooks/usePatientIntake'
import { IntakeImportedConsentsSection } from './IntakeImportedConsentsSection'
import { IntakeSnapshotHeader } from './IntakeSnapshotHeader'
import { IntakeTemplateSections } from './IntakeTemplateSections'
import { IntakeUnmappedAnswersSection } from './IntakeUnmappedAnswersSection'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'

type PatientIntakeSectionProps = {
  patientSlug: string
  enabled: boolean
  reader?: PatientIntakeChartReader
  templates?: IntakeRenderTemplateRegistry
}

export function PatientIntakeSection({
  patientSlug,
  enabled,
  reader = defaultPatientIntakeReader,
  templates,
}: PatientIntakeSectionProps) {
  const query = usePatientIntake(patientSlug, enabled, reader)
  const [searchParams] = useSearchParams()
  const requestedSnapshotSlug = searchParams.get('intake')
  const [selectedIndex, setSelectedIndex] = useState(0)

  const data = query.data
  const snapshots = data?.status === 'connected' ? data.snapshots : []

  useEffect(() => {
    if (requestedSnapshotSlug != null && snapshots.length > 0) {
      const idx = snapshots.findIndex((item) => item.snapshotSlug === requestedSnapshotSlug)
      if (idx >= 0) {
        setSelectedIndex(idx)
        return
      }
    }
    setSelectedIndex(0)
  }, [patientSlug, requestedSnapshotSlug, snapshots])

  if (!enabled) return null

  if (!query.isLoading && !query.isError && data == null) return null

  const safeIndex = snapshots.length > 0 ? Math.min(selectedIndex, snapshots.length - 1) : 0
  const activeSnapshot = snapshots[safeIndex] ?? null

  return (
    <Card id="patient-intake" aria-label="Patient Intake">
      <CardHeader>
        <CardTitle asChild>
          <h2>Patient Intake</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {query.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading patient intake…</p>
        ) : query.isError ? (
          <div
            className="border-destructive/40 bg-destructive/10 flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
            role="alert"
          >
            <span className="text-destructive">Unable to load patient intake.</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
              Retry
            </Button>
          </div>
        ) : data?.status === 'not_connected' ? (
          <p className="text-muted-foreground text-sm">Intake not connected</p>
        ) : activeSnapshot == null ? (
          <p className="text-muted-foreground text-sm">No intake on file</p>
        ) : (
          <>
            <IntakeSnapshotHeader
              snapshot={activeSnapshot}
              latestSubmittedAt={snapshots[0]?.submittedAt ?? null}
              allSnapshots={snapshots}
              selectedIndex={safeIndex}
              onSelectIndex={setSelectedIndex}
            />
            <IntakeTemplateSections snapshot={activeSnapshot} templates={templates} />
            <IntakeImportedConsentsSection consents={activeSnapshot.importedConsents} />
            <IntakeUnmappedAnswersSection unmappedAnswers={activeSnapshot.unmappedAnswers} />
          </>
        )}
      </CardContent>
    </Card>
  )
}
