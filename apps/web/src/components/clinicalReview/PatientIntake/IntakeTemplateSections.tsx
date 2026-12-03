import {
  DEFAULT_INTAKE_RENDER_TEMPLATES,
  INTAKE_CONCEPT_BY_KEY,
  validateImportedIntakeSnapshot,
  type ImportedIntakeSnapshotDto,
  type IntakeDiscrepancyFlag,
  type IntakeRenderTemplateRegistry,
  type Question,
} from '@quiver/types'
import { staffAnswerRows } from '@/lib/questionnaires/staffAnswerRows'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'

type IntakeTemplateSectionsProps = {
  snapshot: ImportedIntakeSnapshotDto
  templates?: IntakeRenderTemplateRegistry
}

const DISCREPANCY_BADGE_LABELS: Record<IntakeDiscrepancyFlag, string> = {
  differs_from_cdr: 'Differs from Suno CDR',
  missing_in_cdr: 'Missing in Suno CDR',
  missing_in_intake: 'Missing in intake',
}

function groupQuestionsBySection(questions: readonly Question[]): Map<string, Question[]> {
  const bySection = new Map<string, Question[]>()
  for (const question of questions) {
    const existing = bySection.get(question.sectionId)
    if (existing == null) {
      bySection.set(question.sectionId, [question])
    } else {
      existing.push(question)
    }
  }
  for (const list of bySection.values()) {
    list.sort((a, b) => a.order - b.order)
  }
  return bySection
}

function isConceptUnverified(
  snapshot: ImportedIntakeSnapshotDto,
  path: string,
  sectionOrder: number,
): boolean {
  const explicit = snapshot.conceptVerification[path]
  if (explicit === 'unverified') return true
  if (explicit === 'verified') return false
  const catalogSection = INTAKE_CONCEPT_BY_KEY.get(path)?.section ?? sectionOrder
  if (catalogSection === 1) return snapshot.sectionVerification['1'] === 'unverified'
  if (catalogSection === 2) return snapshot.sectionVerification['2'] === 'unverified'
  if (catalogSection === 3) return snapshot.sectionVerification['3'] === 'unverified'
  if (catalogSection === 4) return snapshot.sectionVerification['4'] === 'unverified'
  return false
}

export function IntakeTemplateSections({
  snapshot,
  templates = DEFAULT_INTAKE_RENDER_TEMPLATES,
}: IntakeTemplateSectionsProps) {
  // Version-pinned template resolution (Bob R1 #2) + per-snapshot answer-shape
  // validation (Bob R2 L1): a bad snapshot shows its own inline error without
  // blanking the header/picker or other valid snapshots on the chart.
  const validated = validateImportedIntakeSnapshot(snapshot, templates)

  if (validated.templateStatus === 'unsupported_version') {
    return (
      <p className="text-muted-foreground rounded-md border px-3 py-2 text-sm" role="status">
        Template {snapshot.definitionSlug} v{snapshot.definitionVersion} is not available for
        display.
      </p>
    )
  }

  if (validated.templateStatus === 'invalid_answers') {
    return (
      <p
        className="text-destructive border-destructive/40 rounded-md border px-3 py-2 text-sm"
        role="alert"
      >
        This intake snapshot contains invalid answer data and cannot be displayed.
      </p>
    )
  }

  const template = validated.schema
  const orderedSections = [...template.sections].sort((a, b) => a.order - b.order)
  const questionsBySection = groupQuestionsBySection(template.questions)
  const discrepancyFlags = new Map<string, IntakeDiscrepancyFlag>(
    snapshot.discrepancies.map((item) => [item.conceptKey, item.flag]),
  )

  return (
    <div className="flex flex-col gap-5">
      {orderedSections.map((section) => {
        const questions = questionsBySection.get(section.id) ?? []
        const rowOptions = {
          includeUnanswered: true,
          formatMissing: () => 'Not answered',
          overrideText: (path: string) =>
            isConceptUnverified(snapshot, path, section.order) ? 'Not available' : undefined,
        }
        const rows = questions.flatMap((question) =>
          staffAnswerRows(question, snapshot.answers, template.scaleDefinitions, rowOptions),
        )
        return (
          <section key={section.id} className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">{section.title}</h3>
            {rows.length === 0 ? (
              <p className="text-muted-foreground text-sm">No questions in this section.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-1/2">Item</TableHead>
                    <TableHead>Answer</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const flag = discrepancyFlags.get(row.key)
                    return (
                      <TableRow key={row.key}>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{row.prompt}</span>
                            {flag != null ? (
                              <Badge variant="outline">{DISCREPANCY_BADGE_LABELS[flag]}</Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-pre-wrap">{row.text}</TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </section>
        )
      })}
    </div>
  )
}
