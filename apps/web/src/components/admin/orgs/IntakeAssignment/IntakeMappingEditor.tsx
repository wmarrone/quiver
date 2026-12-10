import {
  ARROW_PATIENT_INTAKE_SLUG,
  IMPORTED_CONSENT_KEYS,
  INTAKE_CONCEPT_CATALOG,
  type IntakeConceptMappingRule,
  type IntakeConsentMappingRule,
  type IntakeDssi11Mapping,
  type IntakeHeaderRoles,
  type IntakeSectionVerification,
  type SunoFormQuestion,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'

export type IntakeMappingDraft = {
  sunoFormId: string
  sunoFormTitle: string | null
  sourceSchemaFingerprint: string
  questions: SunoFormQuestion[]
  headerRoles: IntakeHeaderRoles
  conceptMappings: IntakeConceptMappingRule[]
  consentMappings: IntakeConsentMappingRule[]
  sectionVerification: IntakeSectionVerification
  dssi11Mapping: IntakeDssi11Mapping | null
}

type IntakeMappingEditorProps = {
  draft: IntakeMappingDraft
  onChange: (next: IntakeMappingDraft) => void
  onSave: () => void
  saving: boolean
  saveError: string | null
}

const CONCEPT_OPTIONS = INTAKE_CONCEPT_CATALOG.map((item) => ({
  key: item.key,
  label: `${item.label} (${item.key})`,
}))

export function IntakeMappingEditor({
  draft,
  onChange,
  onSave,
  saving,
  saveError,
}: IntakeMappingEditorProps) {
  const singleRuleByQuestion = new Map<string, string>()
  for (const rule of draft.conceptMappings) {
    if (rule.kind === 'single') {
      singleRuleByQuestion.set(rule.sourceQuestionId, rule.conceptKey)
    }
  }

  const consentRuleByQuestion = new Map<string, IntakeConsentMappingRule['consentKey']>()
  for (const rule of draft.consentMappings) {
    consentRuleByQuestion.set(rule.sourceQuestionId, rule.consentKey)
  }

  const handleQuestionMappingChange = (questionId: string, value: string) => {
    const nextConcepts = draft.conceptMappings.filter(
      (r) => !(r.kind === 'single' && r.sourceQuestionId === questionId),
    )
    const nextConsents = draft.consentMappings.filter((r) => r.sourceQuestionId !== questionId)

    if (value.startsWith('concept:')) {
      const conceptKey = value.slice('concept:'.length)
      nextConcepts.push({
        kind: 'single',
        conceptKey,
        sourceQuestionId: questionId,
        verificationState: 'verified',
        valueTransform: 'text',
      })
    } else if (value.startsWith('consent:')) {
      const consentKey = value.slice('consent:'.length) as IntakeConsentMappingRule['consentKey']
      nextConsents.push({
        consentKey,
        sourceQuestionId: questionId,
        signerQuestionId: null,
        proxyRelationshipQuestionId: null,
        signedDateQuestionId: null,
        wordingText: null,
        agreedValues: ['yes', 'true', 'agreed', 'i agree'],
        declinedValues: ['no', 'false', 'declined', 'i decline'],
      })
    }

    onChange({
      ...draft,
      conceptMappings: nextConcepts,
      consentMappings: nextConsents,
    })
  }

  const toggleSubmittedNameQuestion = (questionId: string) => {
    const current = new Set(draft.headerRoles.submittedNameQuestionIds)
    if (current.has(questionId)) current.delete(questionId)
    else current.add(questionId)
    onChange({
      ...draft,
      headerRoles: {
        ...draft.headerRoles,
        submittedNameQuestionIds: [...current],
      },
    })
  }

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle asChild>
            <h3>
              Proposed mapping — Suno form {draft.sunoFormId}
              {draft.sunoFormTitle ? ` (${draft.sunoFormTitle})` : ''}
            </h3>
          </CardTitle>
          <p className="text-muted-foreground mt-1 text-xs">
            Pinned template: <span className="font-mono">{ARROW_PATIENT_INTAKE_SLUG}</span> v1 ·
            Schema fingerprint:{' '}
            <span className="font-mono">{draft.sourceSchemaFingerprint.slice(0, 12)}…</span>
          </p>
        </div>
        <Button type="button" onClick={onSave} disabled={saving}>
          {saving ? 'Saving mapping…' : 'Save mapping version'}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {saveError != null ? (
          <p className="text-destructive text-sm" role="alert">
            {saveError}
          </p>
        ) : null}

        {draft.questions.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No questions returned by Suno for this form.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-xs uppercase">
                  <th className="py-2 pr-4 font-medium">Question ID</th>
                  <th className="py-2 pr-4 font-medium">Suno label</th>
                  <th className="py-2 pr-4 font-medium">Type</th>
                  <th className="py-2 pr-4 font-medium">Header name</th>
                  <th className="py-2 font-medium">Arrow Care target</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {draft.questions.map((q) => {
                  const mappedConcept = singleRuleByQuestion.get(q.questionId)
                  const mappedConsent = consentRuleByQuestion.get(q.questionId)
                  const selectValue =
                    mappedConcept != null
                      ? `concept:${mappedConcept}`
                      : mappedConsent != null
                        ? `consent:${mappedConsent}`
                        : ''
                  const isHeaderName = draft.headerRoles.submittedNameQuestionIds.includes(
                    q.questionId,
                  )
                  return (
                    <tr key={q.questionId}>
                      <td className="py-2 pr-4 font-mono text-xs">{q.questionId}</td>
                      <td className="py-2 pr-4">{q.label}</td>
                      <td className="text-muted-foreground py-2 pr-4 text-xs">{q.fieldType}</td>
                      <td className="py-2 pr-4">
                        <input
                          type="checkbox"
                          aria-label={`Use ${q.questionId} in submitted name`}
                          checked={isHeaderName}
                          onChange={() => toggleSubmittedNameQuestion(q.questionId)}
                        />
                      </td>
                      <td className="py-2">
                        <select
                          aria-label={`Target for question ${q.questionId}`}
                          className="border-input bg-background h-8 max-w-xs rounded-md border px-2 text-xs"
                          value={selectValue}
                          onChange={(e) =>
                            handleQuestionMappingChange(q.questionId, e.target.value)
                          }
                        >
                          <option value="">Unmapped (preserve raw)</option>
                          <optgroup label="Arrow Care intake concepts">
                            {CONCEPT_OPTIONS.map((opt) => (
                              <option key={opt.key} value={`concept:${opt.key}`}>
                                {opt.label}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Section V — Imported consents">
                            {IMPORTED_CONSENT_KEYS.map((ck) => (
                              <option key={ck} value={`consent:${ck}`}>
                                Consent: {ck}
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
