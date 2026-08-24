import { applyColumnMapping, autoMapColumns } from '@/components/import/autoMapColumns'
import { ColumnMapStep } from '@/components/import/ColumnMapStep'
import { CoworkSkillDownloadModal } from '@/components/import/CoworkSkillDownloadModal'
import { mergeNormalizedIntoDraftRows } from '@/components/import/mergeNormalizedDraft'
import { PasteStep } from '@/components/import/PasteStep'
import { ReviewGrid } from '@/components/import/ReviewGrid'
import type {
  ColumnMapping,
  ImportEntityKind,
  ImportFieldConfig,
  ParsedTsv,
  RowActionChoice,
} from '@/components/import/types'
import { parseTsv } from '@/components/import/parseTsv'
import {
  OwnerPracticePicker,
  usePracticeOwnerAvailability,
} from '@/components/operational/OwnerPracticePicker'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useApiClient } from '@/providers/ApiClientProvider'
import { ApiError } from '@quiver/api-client'
import type { ImportBatchResponse, ImportRowAction } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

type WizardStep = 'paste' | 'map' | 'review' | 'results'

type PasteImportPageProps = {
  kind: ImportEntityKind
  title: string
  description: string
  fields: ImportFieldConfig[]
  backHref: string
  backLabel: string
  /** When set (equipment), inject/lock category on every row. */
  lockedCategory?: 'audiology' | 'business'
}

function buildRequestRows(
  rows: Record<string, string>[],
  lockedCategory?: 'audiology' | 'business',
): Record<string, unknown>[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = { ...row }
    if (lockedCategory != null) {
      out.category = lockedCategory
    }
    return out
  })
}

function defaultActions(
  result: ImportBatchResponse,
  existing: Record<number, RowActionChoice>,
): Record<number, RowActionChoice> {
  const next = { ...existing }
  for (const row of result.rows) {
    if (next[row.rowIndex] != null) continue
    if (row.status === 'ok') {
      next[row.rowIndex] = { action: 'create' }
    } else if (row.status === 'error') {
      next[row.rowIndex] = { action: 'skip' }
    } else if (row.status === 'duplicate') {
      // leave unset until user chooses
    }
  }
  return next
}

function actionsPayload(
  result: ImportBatchResponse,
  actions: Record<number, RowActionChoice>,
): { rowIndex: number; action: ImportRowAction; targetSlug?: string }[] {
  return result.rows.map((row) => {
    const choice = actions[row.rowIndex]
    if (choice != null) {
      return {
        rowIndex: row.rowIndex,
        action: choice.action,
        ...(choice.action === 'update' && choice.targetSlug != null
          ? { targetSlug: choice.targetSlug }
          : {}),
      }
    }
    if (row.status === 'ok') return { rowIndex: row.rowIndex, action: 'create' as const }
    return { rowIndex: row.rowIndex, action: 'skip' as const }
  })
}

function rowsHavePracticeColumn(rows: Record<string, string>[]): boolean {
  return rows.every((r) => {
    const p = r.practice?.trim()
    return p != null && p.length > 0
  })
}

/** Keep only error rows; remap to contiguous indices for ReviewGrid. */
function slimToErrorRows(
  result: ImportBatchResponse,
  draftRows: Record<string, string>[],
  actions: Record<number, RowActionChoice>,
): {
  result: ImportBatchResponse
  draftRows: Record<string, string>[]
  actions: Record<number, RowActionChoice>
} {
  const errorRows = result.rows.filter((r) => r.status === 'error')
  const nextDraft: Record<string, string>[] = []
  const nextActions: Record<number, RowActionChoice> = {}
  const remapped = errorRows.map((r, i) => {
    nextDraft.push({ ...(draftRows[r.rowIndex] ?? {}) })
    const choice = actions[r.rowIndex]
    if (choice != null) nextActions[i] = choice
    return { ...r, rowIndex: i }
  })
  return {
    result: { ...result, rows: remapped },
    draftRows: nextDraft,
    actions: nextActions,
  }
}

export function PasteImportPage({
  kind,
  title,
  description,
  fields,
  backHref,
  backLabel,
  lockedCategory,
}: PasteImportPageProps) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const qc = useQueryClient()
  const locationOwnerAvail = usePracticeOwnerAvailability(false)
  const blockLocationImport = kind === 'locations' && locationOwnerAvail.noAttachableOwner

  const [step, setStep] = useState<WizardStep>('paste')
  const [pasteText, setPasteText] = useState('')
  const [parsed, setParsed] = useState<ParsedTsv | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping>([])
  const [draftRows, setDraftRows] = useState<Record<string, string>[]>([])
  const [ownerPracticeSlug, setOwnerPracticeSlug] = useState<string | null | undefined>(undefined)
  const [dryRunResult, setDryRunResult] = useState<ImportBatchResponse | null>(null)
  const [commitResult, setCommitResult] = useState<ImportBatchResponse | null>(null)
  const [actions, setActions] = useState<Record<number, RowActionChoice>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [stepError, setStepError] = useState<string | null>(null)
  const [coworkOpen, setCoworkOpen] = useState(false)
  const [reviewDirty, setReviewDirty] = useState(false)

  const hiddenFieldKeys = useMemo(
    () => (lockedCategory != null ? ['category'] : []),
    [lockedCategory],
  )

  const requiredMapped = useMemo(() => {
    const mapped = new Set(mapping.filter((k): k is string => k != null))
    if (lockedCategory != null) mapped.add('category')
    return fields.filter((f) => f.required && !mapped.has(f.key))
  }, [fields, mapping, lockedCategory])

  // Locations always need a practice owner (picker lock-sets the single-practice case).
  // Do not skip the owner requirement when practices.length === 1 — that hid Network bugs.
  const locationOwnerOk = useMemo(() => {
    if (kind !== 'locations') return true
    if (ownerPracticeSlug != null && ownerPracticeSlug.length > 0) return true
    if (draftRows.length > 0 && rowsHavePracticeColumn(draftRows)) return true
    return false
  }, [kind, ownerPracticeSlug, draftRows])

  const assertLocationOwner = (rows: Record<string, string>[]): string | null => {
    if (kind !== 'locations') return null
    if (ownerPracticeSlug != null && ownerPracticeSlug.length > 0) return null
    if (rowsHavePracticeColumn(rows)) return null
    return 'Select a default owner practice (or map a Practice column).'
  }

  const applyDryRunResult = (result: ImportBatchResponse, baseRows: Record<string, string>[]) => {
    setDraftRows(mergeNormalizedIntoDraftRows(baseRows, result))
    setDryRunResult(result)
    setActions((prev) => defaultActions(result, prev))
    setReviewDirty(false)
    setStep('review')
  }

  const runImport = async (dryRun: boolean) => {
    const ownerErr = assertLocationOwner(draftRows)
    if (ownerErr != null) {
      setError(ownerErr)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const rows = buildRequestRows(draftRows, lockedCategory)
      const body = {
        dryRun,
        ...(ownerPracticeSlug !== undefined ? { ownerPracticeSlug: ownerPracticeSlug ?? null } : {}),
        rows,
        ...(!dryRun && dryRunResult != null
          ? { actions: actionsPayload(dryRunResult, actions) }
          : {}),
      }
      const result =
        kind === 'locations'
          ? await client.locations.importBulk(
              body as Parameters<typeof client.locations.importBulk>[0],
              xOrgContext,
            )
          : await client.equipment.importBulk(
              body as Parameters<typeof client.equipment.importBulk>[0],
              xOrgContext,
            )

      if (dryRun) {
        applyDryRunResult(result, draftRows)
      } else {
        const created = result.summary.created ?? 0
        const updated = result.summary.updated ?? 0
        const skipped = result.summary.skipped ?? 0
        const errors = result.summary.error
        const counts = `created ${created} · updated ${updated} · skipped ${skipped}`
        if (errors === 0) {
          toast.success(`Import succeeded — ${counts}`)
        } else {
          toast.warning(`Import finished with ${errors} error${errors === 1 ? '' : 's'} — ${counts}`)
        }
        const slimmed = slimToErrorRows(result, draftRows, actions)
        setDraftRows(slimmed.draftRows)
        setActions(slimmed.actions)
        setCommitResult(slimmed.result)
        setDryRunResult(null)
        setStep('results')
        void qc.invalidateQueries({ queryKey: [kind === 'locations' ? 'locations' : 'equipment'] })
      }
    } catch (e) {
      const message =
        e instanceof ApiError
          ? (e.detail ?? e.title ?? 'Import request failed')
          : 'Import request failed'
      setError(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  const clearWizard = () => {
    setStep('paste')
    setPasteText('')
    setParsed(null)
    setMapping([])
    setDraftRows([])
    setDryRunResult(null)
    setCommitResult(null)
    setActions({})
    setError(null)
    setStepError(null)
    setReviewDirty(false)
  }

  const fixAndRecheck = () => {
    if (commitResult == null) return
    setDryRunResult(commitResult)
    setCommitResult(null)
    setReviewDirty(false)
    setError(null)
    setStep('review')
  }

  const onPasteNext = () => {
    setStepError(null)
    const p = parseTsv(pasteText)
    if (p.headers.length === 0 || p.rows.length === 0) {
      setStepError('Paste a header row and at least one data row.')
      return
    }
    setParsed(p)
    setMapping(autoMapColumns(p.headers, fields))
    setStep('map')
  }

  const onMapNext = () => {
    setStepError(null)
    if (parsed == null) return
    if (requiredMapped.length > 0) {
      setStepError(`Map required fields: ${requiredMapped.map((f) => f.label).join(', ')}`)
      return
    }
    const mapped = applyColumnMapping(parsed.headers, parsed.rows, mapping)
    if (lockedCategory != null) {
      for (const row of mapped) {
        row.category = lockedCategory
      }
    }
    const ownerErr = assertLocationOwner(mapped)
    if (ownerErr != null) {
      setStepError(ownerErr)
      return
    }
    setDraftRows(mapped)
    setDryRunResult(null)
    setActions({})
    setReviewDirty(false)
    setStep('review')
    void (async () => {
      setBusy(true)
      setError(null)
      try {
        const rows = buildRequestRows(mapped, lockedCategory)
        const body = {
          dryRun: true as const,
          ...(ownerPracticeSlug !== undefined
            ? { ownerPracticeSlug: ownerPracticeSlug ?? null }
            : {}),
          rows,
        }
        const result =
          kind === 'locations'
            ? await client.locations.importBulk(
                body as Parameters<typeof client.locations.importBulk>[0],
                xOrgContext,
              )
            : await client.equipment.importBulk(
                body as Parameters<typeof client.equipment.importBulk>[0],
                xOrgContext,
              )
        applyDryRunResult(result, mapped)
      } catch (e) {
        if (e instanceof ApiError) {
          setError(e.detail ?? e.title ?? 'Validation failed')
        } else {
          setError('Validation failed')
        }
      } finally {
        setBusy(false)
      }
    })()
  }

  const unresolvedDuplicates =
    dryRunResult?.rows.some(
      (r) =>
        r.status === 'duplicate' &&
        (actions[r.rowIndex] == null ||
          (actions[r.rowIndex]?.action === 'update' && !actions[r.rowIndex]?.targetSlug)),
    ) ?? false

  const canCommit =
    dryRunResult != null &&
    !busy &&
    !reviewDirty &&
    !unresolvedDuplicates &&
    locationOwnerOk &&
    dryRunResult.rows.every((r) => {
      const a = actions[r.rowIndex]?.action ?? (r.status === 'ok' ? 'create' : 'skip')
      if (a === 'update') {
        const choice = actions[r.rowIndex]
        return choice?.targetSlug != null && choice.targetSlug.length > 0
      }
      return true
    })

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <p className="text-muted-foreground text-sm">
            <Link to={backHref} className="text-primary hover:underline">
              {backLabel}
            </Link>
            <span aria-hidden> / </span>
            Import
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-muted-foreground text-sm">{description}</p>
        </div>
        <Button type="button" variant="outline" onClick={() => setCoworkOpen(true)}>
          Cowork skill
        </Button>
      </div>

      {step !== 'results' ? (
        <OwnerPracticePicker
          value={ownerPracticeSlug}
          allowNetworkWide={false}
          label="Default owner practice"
          onChange={({ practiceSlug }) => setOwnerPracticeSlug(practiceSlug)}
        />
      ) : null}

      {blockLocationImport ? null : (
      <>
      <div className="text-muted-foreground flex flex-wrap gap-2 text-sm">
        {(['paste', 'map', 'review', 'results'] as WizardStep[]).map((s, i) => (
          <span key={s} className={step === s ? 'text-foreground font-medium' : undefined}>
            {i + 1}. {s[0]!.toUpperCase() + s.slice(1)}
            {i < 3 ? <span className="text-muted-foreground/60"> → </span> : null}
          </span>
        ))}
      </div>


      {error != null ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}

      {step === 'paste' ? (
        <PasteStep
          value={pasteText}
          onChange={setPasteText}
          onNext={onPasteNext}
          error={stepError}
        />
      ) : null}

      {step === 'map' && parsed != null ? (
        <ColumnMapStep
          headers={parsed.headers}
          sampleRow={parsed.rows[0]}
          fields={fields.filter((f) => !hiddenFieldKeys.includes(f.key))}
          mapping={mapping}
          onChange={setMapping}
          onBack={() => {
            setStepError(null)
            setStep('paste')
          }}
          onNext={onMapNext}
          error={stepError}
        />
      ) : null}

      {step === 'review' ? (
        <div className="flex flex-col gap-4">
          {dryRunResult != null ? (
            <p className="text-muted-foreground text-sm">
              {dryRunResult.summary.total} rows · {dryRunResult.summary.ok} ok ·{' '}
              {dryRunResult.summary.duplicate} duplicate · {dryRunResult.summary.error} error
              {reviewDirty ? ' · edits pending re-check' : ''}
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">Validating…</p>
          )}

          <ReviewGrid
            fields={fields}
            rows={draftRows}
            dryRunResult={dryRunResult}
            actions={actions}
            hiddenFieldKeys={hiddenFieldKeys}
            onCellChange={(rowIndex, fieldKey, value) => {
              setReviewDirty(true)
              setDraftRows((prev) => {
                const next = prev.map((r) => ({ ...r }))
                const row = { ...next[rowIndex]! }
                row[fieldKey] = value
                next[rowIndex] = row
                return next
              })
            }}
            onActionChange={(rowIndex, choice) => {
              setActions((prev) => ({ ...prev, [rowIndex]: choice }))
            }}
          />

          {unresolvedDuplicates ? (
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Choose an action for each duplicate row (create, skip, or update).
            </p>
          ) : null}

          {reviewDirty ? (
            <p className="text-sm text-amber-800 dark:text-amber-200">
              Cells changed — run Re-check before importing.
            </p>
          ) : null}

          <div className="flex flex-wrap justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setStep('map')
                setError(null)
              }}
              disabled={busy}
            >
              Back
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy || draftRows.length === 0}
                onClick={() => void runImport(true)}
              >
                {busy ? 'Checking…' : 'Re-check'}
              </Button>
              <Button
                type="button"
                disabled={!canCommit}
                onClick={() => void runImport(false)}
              >
                {busy ? 'Importing…' : 'Import'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {step === 'results' && commitResult != null ? (
        <div className="flex flex-col gap-4">
          <div
            className={
              commitResult.summary.error > 0
                ? 'rounded-md border border-amber-500/40 bg-amber-500/5 p-4 text-sm'
                : 'rounded-md border border-forest/30 bg-forest/5 p-4 text-sm'
            }
          >
            <p className="font-medium">
              {commitResult.summary.error > 0
                ? 'Import finished with errors'
                : 'Import succeeded'}
            </p>
            <p className="text-muted-foreground mt-1">
              Batch {commitResult.importBatchId.slice(0, 8)}… · created{' '}
              {commitResult.summary.created ?? 0} · updated {commitResult.summary.updated ?? 0} ·
              skipped {commitResult.summary.skipped ?? 0} · errors {commitResult.summary.error}
            </p>
            {commitResult.summary.error > 0 ? (
              <p className="mt-2 text-sm text-amber-900 dark:text-amber-100">
                Successful rows were removed. Fix the {commitResult.rows.length} remaining row
                {commitResult.rows.length === 1 ? '' : 's'} below, then re-check and import again.
              </p>
            ) : null}
          </div>

          {commitResult.summary.error === 0 ? (
            <div className="rounded-md border p-6 text-center text-sm">
              <p className="font-medium">
                All {commitResult.summary.total} row
                {commitResult.summary.total === 1 ? '' : 's'} imported
              </p>
              <p className="text-muted-foreground mt-1">
                Nothing left to review. Return to {backLabel.toLowerCase()} or import more.
              </p>
            </div>
          ) : (
            <ReviewGrid
              fields={fields}
              rows={draftRows}
              dryRunResult={commitResult}
              actions={actions}
              hiddenFieldKeys={hiddenFieldKeys}
              readOnly
              onCellChange={() => {}}
              onActionChange={() => {}}
            />
          )}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" asChild>
              <Link to={backHref}>{backLabel}</Link>
            </Button>
            <Button type="button" variant="outline" onClick={clearWizard}>
              Import more
            </Button>
            {commitResult.summary.error > 0 ? (
              <Button type="button" onClick={fixAndRecheck}>
                Fix and re-check
              </Button>
            ) : (
              <Button type="button" asChild>
                <Link to={backHref}>Back to {backLabel}</Link>
              </Button>
            )}
          </div>
        </div>
      ) : null}
      </>
      )}

      <CoworkSkillDownloadModal
        open={coworkOpen}
        onOpenChange={setCoworkOpen}
        entityLabel={kind}
        templateEntity={kind}
      />
    </div>
  )
}
