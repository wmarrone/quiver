import { suggestClientSlug } from '@/lib/clientSlug'
import { PENDING_ACTION } from '@/lib/actionVerbs'
import { useApiClient } from '@/providers/ApiClientProvider'
import {
  ADVANCED_ORG_CREATION_SCENARIO,
  ORG_CREATION_SECTIONS,
  allowedTypesForScenario,
  familiesForScenario,
  followUpsForLaunch,
  recommendedTypeCode,
  relatedSlotsForScenario,
  scenariosForParent,
  scenariosInSection,
  type OrgCreationScenario,
  type RelatedOrgSlot,
} from '@/components/admin/orgs/orgCreationScenarios'
import type {
  AccessFamilies,
  CreateOrgFromScenarioRelated,
  CreateOrgFromScenarioRequest,
  CreateOrgRequest,
  OrgResponse,
  OrgTypeKey,
  OrgWizardRelatedRole,
} from '@quiver/types'
import {
  ALL_ACCESS_FAMILIES,
  EHR_SYSTEMS,
  INVESTOR_ACCESS_FAMILIES,
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
  createOrgRequestSchema,
  ehrBindingFormSchema,
  SLUG_MAX,
} from '@quiver/types'
import { ApiError } from '@quiver/api-client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { cn } from '@quiver/core-ui/lib/utils'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

const AUD_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_CODE = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const NETWORK_CODE = ORG_TYPE_BY_KEY.get('network')!.code
const INVESTOR_CODE = ORG_TYPE_BY_KEY.get('investor')!.code
const SUPPORT_CODE = ORG_TYPE_BY_KEY.get('support_service')!.code
const EHR_NONE = '__none__'

type WizardStep = 'scenario' | 'org' | 'families' | 'related' | 'review'

type OrgDraft = {
  name: string
  type: number
  slug: string
  isHipaaCe: boolean
  ehrSystem?: number
  ehrPracticeId: string
  isPracticeGroup: boolean
}

type RelatedDraft = {
  key: string
  role: OrgWizardRelatedRole
  mode: 'pick' | 'create'
  orgSlug: string
  create: OrgDraft & { accessFamilies: AccessFamilies }
}

export type WizardLaunch =
  | { source: 'list' }
  | { source: 'parent'; parent: OrgResponse; initialScenarioId?: OrgCreationScenario['id'] }

type OrgCreateWizardProps = {
  onSuccess: (org: OrgResponse) => void
  onCancel?: () => void
  /** Parent renders Change scenario (dialog / page header). */
  hideChangeScenarioButton?: boolean
  onChangeScenarioReady?: (reset: (() => void) | null) => void
  onScenarioChange?: (scenario: OrgCreationScenario | null) => void
  launch?: WizardLaunch
}

function isPracticeType(type: number): boolean {
  return type === AUD_CODE || type === ENT_CODE
}

function emptyDraft(type: number, isPracticeGroup: boolean): OrgDraft {
  return {
    name: '',
    type,
    slug: '',
    isHipaaCe: isPracticeType(type) || isPracticeGroup,
    ehrPracticeId: '',
    isPracticeGroup,
  }
}

function draftToCreateRequest(d: OrgDraft): CreateOrgRequest {
  return {
    name: d.name.trim(),
    type: d.type,
    ...(d.slug.trim().length > 0 ? { slug: d.slug.trim() } : {}),
    ...(d.isHipaaCe ? { isHipaaCe: true } : {}),
    ...(d.ehrSystem != null ? { ehrSystem: d.ehrSystem } : {}),
    ...(d.ehrPracticeId.trim() !== '' ? { ehrPracticeId: d.ehrPracticeId.trim() } : {}),
    ...(d.isPracticeGroup ? { isPracticeGroup: true } : {}),
  }
}

function validateDraft(d: OrgDraft): string | null {
  const parsed = createOrgRequestSchema.safeParse(draftToCreateRequest(d))
  if (!parsed.success) {
    return parsed.error.issues[0]?.message ?? 'Invalid organization'
  }
  const ehr = ehrBindingFormSchema.safeParse({
    ehrSystem: d.ehrSystem,
    ehrPracticeId: d.ehrPracticeId,
  })
  if (!ehr.success) {
    return ehr.error.issues[0]?.message ?? 'Invalid EHR binding'
  }
  return null
}

function relatedRowsForSlots(
  rows: RelatedDraft[],
  slots: readonly RelatedOrgSlot[],
): RelatedDraft[] {
  const allowed = new Set(slots.map((s) => s.role))
  return rows.filter((r) => allowed.has(r.role))
}

function reviewableRelated(rows: RelatedDraft[]): RelatedDraft[] {
  return rows.filter((r) => r.mode === 'create' || r.orgSlug.trim() !== '')
}

function typeKey(type: number): OrgTypeKey | null {
  return (ORG_TYPE_BY_CODE.get(type)?.key as OrgTypeKey | undefined) ?? null
}

function showsFamilies(scenario: OrgCreationScenario, type: number): boolean {
  if (scenario.id === 'investor' || type === INVESTOR_CODE) {
    return false
  }
  return true
}

function nextKey(): string {
  return suggestClientSlug(8)
}

export function OrgCreateWizard({
  onSuccess,
  onCancel,
  hideChangeScenarioButton = false,
  onChangeScenarioReady,
  onScenarioChange,
  launch = { source: 'list' },
}: OrgCreateWizardProps) {
  const client = useApiClient()
  const qc = useQueryClient()
  const parentLaunch = launch.source === 'parent' ? launch : null
  const parentScenarios = useMemo(
    () => (parentLaunch != null ? scenariosForParent(parentLaunch.parent) : []),
    [parentLaunch],
  )
  const initialScenario = useMemo(() => {
    if (parentLaunch == null) {
      return null
    }
    if (parentLaunch.initialScenarioId != null) {
      return (
        parentScenarios.find((s) => s.id === parentLaunch.initialScenarioId) ??
        parentScenarios[0] ??
        null
      )
    }
    return parentScenarios.length === 1 ? (parentScenarios[0] ?? null) : null
  }, [parentLaunch, parentScenarios])

  const [scenario, setScenario] = useState<OrgCreationScenario | null>(initialScenario)
  const [step, setStep] = useState<WizardStep>(initialScenario != null ? 'org' : 'scenario')
  const [org, setOrg] = useState<OrgDraft>(() => {
    if (initialScenario == null) {
      return emptyDraft(AUD_CODE, false)
    }
    return emptyDraft(
      recommendedTypeCode(initialScenario) ?? AUD_CODE,
      initialScenario.isPracticeGroup === true,
    )
  })
  const [families, setFamilies] = useState<AccessFamilies>(() => {
    if (initialScenario == null) {
      return { ...ALL_ACCESS_FAMILIES }
    }
    return (
      familiesForScenario(
        initialScenario.id,
        recommendedTypeCode(initialScenario) ?? AUD_CODE,
        initialScenario.isPracticeGroup === true,
      ) ?? { ...INVESTOR_ACCESS_FAMILIES }
    )
  })
  const [related, setRelated] = useState<RelatedDraft[]>([])
  const [isHipaaBa, setIsHipaaBa] = useState(false)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [draftEpoch, setDraftEpoch] = useState(0)

  const canChangeScenario = parentLaunch == null || parentScenarios.length > 1

  const resetDraftState = useCallback(() => {
    setOrg(emptyDraft(AUD_CODE, false))
    setFamilies({ ...ALL_ACCESS_FAMILIES })
    setRelated([])
    setIsHipaaBa(false)
    setFieldError(null)
    setDraftEpoch((n) => n + 1)
  }, [])

  const resetToScenarioPicker = useCallback(() => {
    if (!canChangeScenario) {
      return
    }
    setScenario(null)
    setStep('scenario')
    resetDraftState()
  }, [canChangeScenario, resetDraftState])

  useEffect(() => {
    if (onChangeScenarioReady == null) {
      return
    }
    if (scenario != null && step !== 'scenario' && canChangeScenario) {
      onChangeScenarioReady(resetToScenarioPicker)
      return () => {
        onChangeScenarioReady(null)
      }
    }
    onChangeScenarioReady(null)
  }, [scenario, step, onChangeScenarioReady, resetToScenarioPicker, canChangeScenario])

  useEffect(() => {
    onScenarioChange?.(scenario)
  }, [scenario, onScenarioChange])

  const orgsQuery = useQuery({
    queryKey: ['orgs', { includeDeactivated: false }],
    queryFn: () => client.orgs.list({ includeDeactivated: false }),
  })
  const directory = orgsQuery.data ?? []

  const createMut = useMutation({
    mutationFn: ({ body }: { body: CreateOrgFromScenarioRequest; addAnother: boolean }) =>
      client.orgs.createFromScenario(body),
    onSuccess: async (result, { addAnother }) => {
      await qc.invalidateQueries({ queryKey: ['orgs'] })
      await qc.invalidateQueries({ queryKey: ['org-relationships'] })
      await qc.invalidateQueries({ queryKey: ['orgNetwork'] })
      toast.success('Organization created.')
      if (addAnother && scenario != null) {
        pickScenario(scenario)
        return
      }
      onSuccess(result.org)
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? (err.detail ?? err.title) : null
      toast.error(detail != null && detail.length > 0 ? detail : 'Could not create organization.')
    },
  })

  function pickScenario(s: OrgCreationScenario) {
    const type = recommendedTypeCode(s) ?? AUD_CODE
    const pg = s.isPracticeGroup === true
    setScenario(s)
    setOrg(emptyDraft(type, pg))
    const defs = familiesForScenario(s.id, type, pg)
    setFamilies(defs ?? { ...INVESTOR_ACCESS_FAMILIES })
    setRelated([])
    setIsHipaaBa(false)
    setFieldError(null)
    setDraftEpoch((n) => n + 1)
    setStep('org')
  }

  function goBack() {
    setFieldError(null)
    if (step === 'org') {
      if (!canChangeScenario) {
        onCancel?.()
        return
      }
      setScenario(null)
      setStep('scenario')
      return
    }
    if (step === 'families') {
      setStep('org')
      return
    }
    if (step === 'related') {
      setStep(scenario != null && showsFamilies(scenario, org.type) ? 'families' : 'org')
      return
    }
    if (step === 'review') {
      if (slots.length > 0) {
        setStep('related')
        return
      }
      setStep(scenario != null && showsFamilies(scenario, org.type) ? 'families' : 'org')
    }
  }

  function continueFromOrg() {
    const err = validateDraft(org)
    if (err != null) {
      setFieldError(err)
      return
    }
    setFieldError(null)
    if (scenario != null && showsFamilies(scenario, org.type)) {
      setStep('families')
      return
    }
    setStep(slots.length > 0 ? 'related' : 'review')
  }

  function continueFromFamilies() {
    if (org.type === SUPPORT_CODE && families.clinical && !isHipaaBa) {
      setFieldError('HIPAA BA is required when this Support Service is granted clinical access.')
      return
    }
    setFieldError(null)
    setStep(slots.length > 0 ? 'related' : 'review')
  }

  const slots = useMemo(() => {
    if (scenario == null) {
      return []
    }
    return relatedSlotsForScenario(scenario, typeKey(org.type))
  }, [scenario, org.type])

  function buildRequest(): CreateOrgFromScenarioRequest | null {
    if (scenario == null) {
      return null
    }
    const relatedPayload: CreateOrgFromScenarioRelated[] = []
    for (const row of related) {
      if (row.mode === 'pick') {
        if (row.orgSlug.trim() === '') {
          continue
        }
        relatedPayload.push({ role: row.role, orgSlug: row.orgSlug.trim() })
      } else {
        const err = validateDraft(row.create)
        if (err != null) {
          setFieldError(`${row.role}: ${err}`)
          return null
        }
        relatedPayload.push({
          role: row.role,
          create: {
            ...draftToCreateRequest(row.create),
            ...(showsFamilies(scenario, row.create.type)
              ? { accessFamilies: row.create.accessFamilies }
              : {}),
          },
        })
      }
    }
    const body: CreateOrgFromScenarioRequest = {
      scenarioId: scenario.id,
      org: draftToCreateRequest(org),
      related: relatedPayload,
      ...(parentLaunch != null ? { parentOrgSlug: parentLaunch.parent.slug } : {}),
    }
    if (scenario.id !== 'investor' && org.type !== INVESTOR_CODE) {
      body.accessFamilies = families
    }
    if (org.type === SUPPORT_CODE) {
      body.isHipaaBa = isHipaaBa
    }
    if (org.type === SUPPORT_CODE && families.clinical) {
      const hasClient = relatedPayload.some((r) => r.role === 'support_client')
      if (!hasClient) {
        setFieldError(
          'A Support Service org with clinical access needs at least one client organization.',
        )
        return null
      }
    }
    return body
  }

  function continueFromRelated() {
    for (const row of related) {
      if (row.mode === 'create') {
        const err = validateDraft(row.create)
        if (err != null) {
          setFieldError(`${row.role}: ${err}`)
          return
        }
      }
    }
    setFieldError(null)
    setStep('review')
  }

  function submit(addAnother = false) {
    const body = buildRequest()
    if (body == null) {
      return
    }
    createMut.mutate({ body, addAnother })
  }

  if (scenario == null || step === 'scenario') {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {parentLaunch != null
              ? `What are you adding under ${parentLaunch.parent.name}?`
              : 'What are you setting up?'}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {parentLaunch != null
              ? 'Choose a child this organization can own. The parent edge is attached automatically.'
              : 'Pick a scenario based on how this org will interact with others. Use Advanced only when you already know the exact type.'}
          </p>
        </div>
        {parentLaunch != null ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {parentScenarios.map((s) => {
              const allowed = allowedTypesForScenario(s)
              const typeHint =
                allowed.length === 1 ? allowed[0]!.name : allowed.map((t) => t.name).join(' or ')
              return (
                <button
                  key={s.id}
                  type="button"
                  className="hover:bg-muted/50 flex flex-col items-start gap-1 rounded-md border p-4 text-left transition-colors"
                  onClick={() => pickScenario(s)}
                >
                  <span className="font-medium">{s.title}</span>
                  <span className="text-muted-foreground text-sm">{s.summary}</span>
                  <span className="text-muted-foreground mt-1 text-xs">Creates: {typeHint}</span>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            {ORG_CREATION_SECTIONS.map((section) => (
              <div key={section.id} className="flex flex-col gap-2">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight">{section.title}</h3>
                  <p className="text-muted-foreground text-xs">{section.description}</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {scenariosInSection(section.id).map((s) => {
                    const allowed = allowedTypesForScenario(s)
                    const typeHint =
                      allowed.length === 1
                        ? allowed[0]!.name
                        : allowed.map((t) => t.name).join(' or ')
                    return (
                      <button
                        key={s.id}
                        type="button"
                        className="hover:bg-muted/50 flex flex-col items-start gap-1 rounded-md border p-4 text-left transition-colors"
                        onClick={() => pickScenario(s)}
                      >
                        <span className="font-medium">{s.title}</span>
                        <span className="text-muted-foreground text-sm">{s.summary}</span>
                        <span className="text-muted-foreground mt-1 text-xs">{s.interaction}</span>
                        <span className="text-muted-foreground mt-1 text-xs">
                          Creates: {typeHint}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          {parentLaunch == null ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => pickScenario(ADVANCED_ORG_CREATION_SCENARIO)}
            >
              Advanced
            </Button>
          ) : (
            <span />
          )}
          {onCancel != null ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-muted/30 rounded-lg border p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
            {stepLabel(step)} · {scenario.title}
          </p>
          {hideChangeScenarioButton || !canChangeScenario ? null : (
            <Button type="button" variant="secondary" size="sm" onClick={resetToScenarioPicker}>
              Change scenario
            </Button>
          )}
        </div>
        {parentLaunch != null ? (
          <Alert variant="info" className="mt-3">
            <AlertTitle>Parent</AlertTitle>
            <AlertDescription>
              This organization will be attached under {parentLaunch.parent.name}.
            </AlertDescription>
          </Alert>
        ) : null}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Alert variant="info">
            <AlertTitle>Use when</AlertTitle>
            <AlertDescription>{scenario.useWhen}</AlertDescription>
          </Alert>
          <Alert variant="warning">
            <AlertTitle>Don’t use when</AlertTitle>
            <AlertDescription>{scenario.dontUseWhen}</AlertDescription>
          </Alert>
        </div>
      </div>

      {step === 'org' ? (
        <OrgDraftFields
          key={draftEpoch}
          draft={org}
          allowedTypes={allowedTypesForScenario(scenario)}
          lockPracticeGroup={scenario.isPracticeGroup === true}
          allowPracticeGroupToggle={scenario.id === 'advanced'}
          error={fieldError}
          onChange={(next) => {
            const isPracticeGroup =
              scenario.isPracticeGroup === true
                ? true
                : next.type === NETWORK_CODE
                  ? next.isPracticeGroup
                  : false
            if (next.type !== org.type || isPracticeGroup !== org.isPracticeGroup) {
              const defs = familiesForScenario(scenario.id, next.type, isPracticeGroup)
              setFamilies(defs ?? { ...INVESTOR_ACCESS_FAMILIES })
            }
            if (next.type !== org.type) {
              setRelated((prev) =>
                relatedRowsForSlots(prev, relatedSlotsForScenario(scenario, typeKey(next.type))),
              )
            }
            const keepEhr = isPracticeType(next.type)
            setOrg({
              ...next,
              isPracticeGroup,
              isHipaaCe: isPracticeType(next.type) || isPracticeGroup ? true : next.isHipaaCe,
              ...(keepEhr ? {} : { ehrSystem: undefined, ehrPracticeId: '' }),
            })
          }}
        />
      ) : null}

      {step === 'families' ? (
        <FamiliesStep
          families={families}
          onChange={setFamilies}
          showBa={org.type === SUPPORT_CODE}
          isHipaaBa={isHipaaBa}
          onBaChange={setIsHipaaBa}
          error={fieldError}
        />
      ) : null}

      {step === 'related' ? (
        <RelatedStep
          slots={slots}
          related={related}
          directory={directory}
          onChange={setRelated}
          error={fieldError}
        />
      ) : null}

      {step === 'review' ? (
        <ReviewStep
          scenario={scenario}
          org={org}
          families={families}
          related={reviewableRelated(related)}
          directory={directory}
          isHipaaBa={org.type === SUPPORT_CODE ? isHipaaBa : null}
          followUps={followUpsForLaunch(scenario, parentLaunch != null ? 'parent' : 'list')}
          error={fieldError}
        />
      ) : null}

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={goBack} disabled={createMut.isPending}>
          Back
        </Button>
        {step === 'org' ? (
          <Button type="button" onClick={continueFromOrg}>
            Continue
          </Button>
        ) : null}
        {step === 'families' ? (
          <Button type="button" onClick={continueFromFamilies}>
            Continue
          </Button>
        ) : null}
        {step === 'related' ? (
          <Button type="button" onClick={continueFromRelated}>
            Continue
          </Button>
        ) : null}
        {step === 'review' ? (
          parentLaunch != null ? (
            <>
              <Button
                type="button"
                variant="outline"
                disabled={createMut.isPending}
                onClick={() => submit(true)}
              >
                {createMut.isPending ? PENDING_ACTION.create : 'Create and add another'}
              </Button>
              <Button type="button" disabled={createMut.isPending} onClick={() => submit(false)}>
                {createMut.isPending ? PENDING_ACTION.create : 'Create'}
              </Button>
            </>
          ) : (
            <Button type="button" disabled={createMut.isPending} onClick={() => submit(false)}>
              {createMut.isPending ? PENDING_ACTION.create : 'Create organization'}
            </Button>
          )
        ) : null}
      </div>
    </div>
  )
}

function stepLabel(step: WizardStep): string {
  switch (step) {
    case 'scenario':
      return 'Scenario'
    case 'org':
      return 'This organization'
    case 'families':
      return 'Data access'
    case 'related':
      return 'Connections'
    case 'review':
      return 'Review'
  }
}

function showsHipaaCe(type: number, isPracticeGroup: boolean): boolean {
  return isPracticeType(type) || isPracticeGroup
}

function isAudEntTypeChoice(types: readonly { key: string }[]): boolean {
  return (
    types.length > 1 && types.every((t) => t.key === 'aud_practice' || t.key === 'ent_practice')
  )
}

function ReadOnlyFact({
  label,
  value,
  description,
  className,
}: {
  label: string
  value?: string
  description?: string
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <p className="text-sm font-medium">{label}</p>
      {value != null && value.length > 0 ? <p className="text-sm">{value}</p> : null}
      {description != null && description.length > 0 ? (
        <p className="text-muted-foreground text-xs leading-relaxed">{description}</p>
      ) : null}
    </div>
  )
}

function OrgDraftFields({
  draft,
  allowedTypes,
  lockPracticeGroup,
  allowPracticeGroupToggle = false,
  error,
  onChange,
  idPrefix = 'org',
}: {
  draft: OrgDraft
  allowedTypes: readonly { code: number; name: string; key: string; description: string }[]
  lockPracticeGroup: boolean
  allowPracticeGroupToggle?: boolean
  error: string | null
  onChange: (next: OrgDraft) => void
  idPrefix?: string
}) {
  const isPractice = isPracticeType(draft.type)
  const isPracticeGroup = lockPracticeGroup || draft.isPracticeGroup
  const typeLocked = allowedTypes.length === 1
  const lockedType = typeLocked ? allowedTypes[0]! : ORG_TYPE_BY_CODE.get(draft.type)
  const showHipaa = showsHipaaCe(draft.type, isPracticeGroup)
  const [slugOpen, setSlugOpen] = useState(draft.slug.trim().length > 0)

  return (
    <FieldGroup>
      {error != null ? <p className="text-destructive text-sm">{error}</p> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field className="sm:col-span-2">
          <FieldLabel htmlFor={`${idPrefix}-name`}>Name</FieldLabel>
          <Input
            id={`${idPrefix}-name`}
            value={draft.name}
            autoComplete="organization"
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={slugOpen ? `${idPrefix}-slug` : undefined}>Slug</FieldLabel>
          {slugOpen ? (
            <>
              <div className="flex gap-2">
                <Input
                  id={`${idPrefix}-slug`}
                  value={draft.slug}
                  placeholder="letters and numbers"
                  maxLength={SLUG_MAX}
                  onChange={(e) => onChange({ ...draft, slug: e.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSlugOpen(false)
                    onChange({ ...draft, slug: '' })
                  }}
                >
                  Use generated
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  variant={draft.slug.length >= SLUG_MAX ? 'warning' : 'secondary'}
                  className="tabular-nums"
                  aria-live="polite"
                >
                  {draft.slug.length} / {SLUG_MAX}
                </Badge>
                <FieldDescription className="mt-0">1–24 letters or numbers.</FieldDescription>
              </div>
            </>
          ) : (
            <div className="flex h-9 items-center justify-between gap-2">
              <p className="text-muted-foreground text-sm">Generated automatically</p>
              <Button type="button" variant="outline" size="sm" onClick={() => setSlugOpen(true)}>
                Set slug
              </Button>
            </div>
          )}
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {typeLocked && lockedType != null ? (
          <ReadOnlyFact
            className="sm:col-span-2"
            label="Type"
            description={
              isPracticeGroup
                ? 'Practice group: One legal practice on more than one EHR. Stored as a Network so each EHR instance stays its own practice org.'
                : `${lockedType.name}: ${lockedType.description}`
            }
          />
        ) : isAudEntTypeChoice(allowedTypes) ? (
          <Field className="sm:col-span-2">
            <FieldLabel>Type</FieldLabel>
            <RadioGroup
              value={String(draft.type)}
              onValueChange={(v) => onChange({ ...draft, type: Number(v) })}
              className="flex gap-4 pt-1"
            >
              {allowedTypes.map((t) => (
                <div key={t.code} className="flex items-center gap-2">
                  <RadioGroupItem value={String(t.code)} id={`${idPrefix}-type-${t.key}`} />
                  <Label htmlFor={`${idPrefix}-type-${t.key}`} className="font-normal">
                    {t.key === 'aud_practice'
                      ? 'Audiology'
                      : t.key === 'ent_practice'
                        ? 'ENT'
                        : t.name}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </Field>
        ) : (
          <Field className="sm:col-span-2">
            <FieldLabel>Type</FieldLabel>
            <Select
              value={String(draft.type)}
              onValueChange={(v) => onChange({ ...draft, type: Number(v) })}
            >
              <FieldSelectTrigger className="w-full">
                <SelectValue placeholder="Select organization type" />
              </FieldSelectTrigger>
              <SelectContent>
                {allowedTypes.map((t) => (
                  <SelectItem key={t.code} value={String(t.code)}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
        {showHipaa ? (
          <ReadOnlyFact
            label="HIPAA covered entity"
            description={
              isPracticeGroup
                ? 'A practice group is one legal practice, so it is a HIPAA covered entity. Each EHR instance is also created as a covered-entity practice org.'
                : 'ENT/Audiology practices are always HIPAA covered entities.'
            }
          />
        ) : null}
      </div>
      {isPractice ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Field className="sm:col-span-2">
            <FieldLabel htmlFor={`${idPrefix}-ehr-system`}>EHR system</FieldLabel>
            <Select
              value={draft.ehrSystem != null ? String(draft.ehrSystem) : EHR_NONE}
              onValueChange={(v) =>
                onChange({ ...draft, ehrSystem: v === EHR_NONE ? undefined : Number(v) })
              }
            >
              <FieldSelectTrigger id={`${idPrefix}-ehr-system`} className="w-full">
                <SelectValue placeholder="Not connected" />
              </FieldSelectTrigger>
              <SelectContent>
                <SelectItem value={EHR_NONE}>Not connected</SelectItem>
                {EHR_SYSTEMS.map((s) => (
                  <SelectItem key={s.code} value={String(s.code)}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor={`${idPrefix}-ehr`}>EHR Practice ID</FieldLabel>
            <Input
              id={`${idPrefix}-ehr`}
              value={draft.ehrPracticeId}
              placeholder="Vendor tenant id from the EHR"
              onChange={(e) => onChange({ ...draft, ehrPracticeId: e.target.value })}
            />
          </Field>
        </div>
      ) : null}
      {lockPracticeGroup ? (
        <div className="bg-muted/40 rounded-md border px-3 py-2 text-sm">
          <p className="font-medium">Practice group</p>
          <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
            This Network will be flagged as a practice group (one legal practice across multiple EHR
            instances). If you use operating units, each one belongs to a single member practice. A
            unit cannot span two EHRs.
          </p>
        </div>
      ) : allowPracticeGroupToggle && draft.type === NETWORK_CODE ? (
        <Field orientation="horizontal">
          <Checkbox
            id={`${idPrefix}-pg`}
            checked={draft.isPracticeGroup}
            onCheckedChange={(c) => onChange({ ...draft, isPracticeGroup: c === true })}
          />
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor={`${idPrefix}-pg`}>Practice group</FieldLabel>
            <FieldDescription>
              One legal practice across multiple EHR instances. Prefer the Practice group scenario;
              use this toggle only when you already know the Network should be a practice group.
            </FieldDescription>
          </div>
        </Field>
      ) : null}
    </FieldGroup>
  )
}

function FamiliesStep({
  families,
  onChange,
  showBa,
  isHipaaBa,
  onBaChange,
  error,
}: {
  families: AccessFamilies
  onChange: (next: AccessFamilies) => void
  showBa: boolean
  isHipaaBa: boolean
  onBaChange: (v: boolean) => void
  error: string | null
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-base font-semibold">What data will this org’s users need?</h3>
        <p className="text-muted-foreground text-sm">
          These apply to this org’s users at home and when they look into related practices. Admin
          (manage users) stays on for org admins.
        </p>
      </div>
      {error != null ? <p className="text-destructive text-sm">{error}</p> : null}
      <FamilyToggle
        id="fam-clinical"
        label="Clinical"
        description="PHI, CDR, Bullseye, and guest clinical workflows."
        checked={families.clinical}
        onCheckedChange={(c) => onChange({ ...families, clinical: c })}
      />
      <FamilyToggle
        id="fam-financial"
        label="Financial"
        description="Dashboards and VCP."
        checked={families.financial}
        onCheckedChange={(c) => onChange({ ...families, financial: c })}
      />
      <FamilyToggle
        id="fam-operational"
        label="Operational"
        description="IWMS facilities, equipment, and location management."
        checked={families.operational}
        onCheckedChange={(c) => onChange({ ...families, operational: c })}
      />
      {showBa ? (
        <div className="rounded-md border px-3 py-2">
          <Field orientation="horizontal">
            <Checkbox
              id="fam-ba"
              checked={isHipaaBa}
              onCheckedChange={(c) => onBaChange(c === true)}
            />
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="fam-ba">HIPAA business associate</FieldLabel>
              <FieldDescription>
                Required when clinical access is on. Only enable when a real BAA covers PHI.
              </FieldDescription>
            </div>
          </Field>
        </div>
      ) : null}
    </div>
  )
}

function FamilyToggle({
  id,
  label,
  description,
  checked,
  onCheckedChange,
}: {
  id: string
  label: string
  description: string
  checked: boolean
  onCheckedChange: (c: boolean) => void
}) {
  return (
    <div className="rounded-md border px-3 py-2">
      <Field orientation="horizontal">
        <Checkbox id={id} checked={checked} onCheckedChange={(c) => onCheckedChange(c === true)} />
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor={id}>{label}</FieldLabel>
          <FieldDescription>{description}</FieldDescription>
        </div>
      </Field>
    </div>
  )
}

function RelatedStep({
  slots,
  related,
  directory,
  onChange,
  error,
}: {
  slots: readonly RelatedOrgSlot[]
  related: RelatedDraft[]
  directory: OrgResponse[]
  onChange: (next: RelatedDraft[]) => void
  error: string | null
}) {
  if (slots.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No related organizations are required. Continue to review, or go back.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold">
          {slots.length === 1 && slots[0]?.role === 'member_practice'
            ? 'Member practices'
            : 'How does it connect?'}
        </h3>
        <p className="text-muted-foreground text-sm">
          Optional. Pick an existing org or create one if it does not exist yet (one hop only).
        </p>
      </div>
      {error != null ? <p className="text-destructive text-sm">{error}</p> : null}
      {slots.map((slot) => {
        const rows = related.filter((r) => r.role === slot.role)
        const canAdd = slot.multiplicity === 'many' || rows.length === 0
        return (
          <div key={slot.role} className="flex flex-col gap-2 rounded-md border p-3">
            <div>
              <p className="font-medium">{slot.label}</p>
              <p className="text-muted-foreground text-xs">{slot.hint}</p>
            </div>
            {rows.map((row) => (
              <RelatedRow
                key={row.key}
                slot={slot}
                row={row}
                directory={directory}
                onChange={(next) => onChange(related.map((r) => (r.key === row.key ? next : r)))}
                onRemove={() => onChange(related.filter((r) => r.key !== row.key))}
              />
            ))}
            {canAdd ? (
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onChange([
                      ...related,
                      {
                        key: nextKey(),
                        role: slot.role,
                        mode: 'pick',
                        orgSlug: '',
                        create: {
                          ...emptyDraft(
                            ORG_TYPE_BY_KEY.get(slot.allowedTypeKeys[0]!)!.code,
                            slot.createIsPracticeGroup === true,
                          ),
                          accessFamilies: { ...ALL_ACCESS_FAMILIES },
                        },
                      },
                    ])
                  }
                >
                  Pick existing
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onChange([
                      ...related,
                      {
                        key: nextKey(),
                        role: slot.role,
                        mode: 'create',
                        orgSlug: '',
                        create: {
                          ...emptyDraft(
                            ORG_TYPE_BY_KEY.get(slot.allowedTypeKeys[0]!)!.code,
                            slot.createIsPracticeGroup === true,
                          ),
                          accessFamilies: { ...ALL_ACCESS_FAMILIES },
                        },
                      },
                    ])
                  }
                >
                  Create new
                </Button>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function RelatedRow({
  slot,
  row,
  directory,
  onChange,
  onRemove,
}: {
  slot: RelatedOrgSlot
  row: RelatedDraft
  directory: OrgResponse[]
  onChange: (next: RelatedDraft) => void
  onRemove: () => void
}) {
  const allowedCodes = new Set(slot.allowedTypeKeys.map((k) => ORG_TYPE_BY_KEY.get(k)!.code))
  const options = directory.filter((o) => {
    if (!allowedCodes.has(o.type)) {
      return false
    }
    if (slot.createIsPracticeGroup === true && !o.isPracticeGroup) {
      return false
    }
    if (slot.createIsPracticeGroup === false && o.type === NETWORK_CODE && o.isPracticeGroup) {
      return false
    }
    return true
  })
  const allowedTypes = slot.allowedTypeKeys
    .map((k) => ORG_TYPE_BY_KEY.get(k))
    .filter((t): t is NonNullable<typeof t> => t != null)

  return (
    <div className="bg-muted/20 flex flex-col gap-2 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{row.mode === 'pick' ? 'Existing org' : 'New org'}</p>
        <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
          Remove
        </Button>
      </div>
      {row.mode === 'pick' ? (
        <Field>
          <FieldLabel className="sr-only">Select organization</FieldLabel>
          <Select
            value={row.orgSlug || undefined}
            onValueChange={(v) => onChange({ ...row, orgSlug: v })}
          >
            <FieldSelectTrigger className="w-full">
              <SelectValue placeholder="Select organization" />
            </FieldSelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.slug} value={o.slug}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      ) : (
        <>
          <OrgDraftFields
            draft={row.create}
            allowedTypes={allowedTypes}
            lockPracticeGroup={slot.createIsPracticeGroup === true}
            error={null}
            idPrefix={`rel-${row.key}`}
            onChange={(next) => onChange({ ...row, create: { ...row.create, ...next } })}
          />
          {row.create.type !== INVESTOR_CODE ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Access for this new org’s users</p>
              <FamilyToggle
                id={`rel-${row.key}-c`}
                label="Clinical"
                description="PHI and clinical tools."
                checked={row.create.accessFamilies.clinical}
                onCheckedChange={(c) =>
                  onChange({
                    ...row,
                    create: {
                      ...row.create,
                      accessFamilies: { ...row.create.accessFamilies, clinical: c },
                    },
                  })
                }
              />
              <FamilyToggle
                id={`rel-${row.key}-f`}
                label="Financial"
                description="Dashboards and financial tools."
                checked={row.create.accessFamilies.financial}
                onCheckedChange={(c) =>
                  onChange({
                    ...row,
                    create: {
                      ...row.create,
                      accessFamilies: { ...row.create.accessFamilies, financial: c },
                    },
                  })
                }
              />
              <FamilyToggle
                id={`rel-${row.key}-o`}
                label="Operational"
                description="IWMS facilities and equipment."
                checked={row.create.accessFamilies.operational}
                onCheckedChange={(c) =>
                  onChange({
                    ...row,
                    create: {
                      ...row.create,
                      accessFamilies: { ...row.create.accessFamilies, operational: c },
                    },
                  })
                }
              />
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

function ReviewStep({
  scenario,
  org,
  families,
  related,
  directory,
  isHipaaBa,
  followUps,
  error,
}: {
  scenario: OrgCreationScenario
  org: OrgDraft
  families: AccessFamilies
  related: RelatedDraft[]
  directory: OrgResponse[]
  isHipaaBa: boolean | null
  followUps: readonly string[]
  error: string | null
}) {
  const typeName = ORG_TYPE_BY_CODE.get(org.type)?.name ?? String(org.type)
  return (
    <div className="flex flex-col gap-3 text-sm">
      {error != null ? <p className="text-destructive text-sm">{error}</p> : null}
      <div className="rounded-md border px-3 py-2">
        <p className="font-medium">{org.name || '(unnamed)'}</p>
        <p className="text-muted-foreground">
          {typeName}
          {org.isPracticeGroup ? ' · practice group' : ''}
        </p>
        <p className="text-muted-foreground mt-1">
          Access: {families.clinical ? 'Clinical' : null}
          {families.clinical && (families.financial || families.operational) ? ', ' : null}
          {families.financial ? 'Financial' : null}
          {families.financial && families.operational ? ', ' : null}
          {families.operational ? 'Operational' : null}
          {!families.clinical && !families.financial && !families.operational
            ? 'None selected'
            : null}
        </p>
        {isHipaaBa != null ? (
          <p className="text-muted-foreground">HIPAA BA: {isHipaaBa ? 'yes' : 'no'}</p>
        ) : null}
      </div>
      {related.length > 0 ? (
        <ul className="list-disc space-y-1 pl-5">
          {related.map((r) => {
            if (r.mode === 'pick') {
              const existing = directory.find((o) => o.slug === r.orgSlug)
              return (
                <li key={r.key}>
                  {r.role}: {existing?.name ?? r.orgSlug} (existing)
                </li>
              )
            }
            return (
              <li key={r.key}>
                {r.role}: create {r.create.name || '(unnamed)'}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">No related organizations in this create.</p>
      )}
      {followUps.length > 0 ? (
        <div className="bg-muted/40 rounded-md border px-3 py-2">
          <p className="font-medium">After create</p>
          <ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-5">
            {followUps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-muted-foreground text-xs">{scenario.interaction}</p>
    </div>
  )
}
