import { suggestClientSlug } from '@/lib/clientSlug'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { PLATFORM_ORG_TYPE_CODE } from '@/lib/platformAdmin'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { CreateOrgRequest, OrgResponse, PatchOrgRequest } from '@quiver/types'
import {
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
  ORG_TYPES,
  ORG_TYPES_CREATABLE,
  EHR_SYSTEMS,
  createOrgFormSchema,
  orgEditFormSchema,
  type CreateOrgFormValues,
  type OrgEditFormValues,
} from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useEffect, useMemo } from 'react'
import { toast } from 'sonner'
import { PENDING_ACTION } from '@/lib/actionVerbs'

const AUD_PRACTICE_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_PRACTICE_CODE = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const NETWORK_CODE = ORG_TYPE_BY_KEY.get('network')!.code

const EHR_NONE_VALUE = '__none__'

function ehrSelectValue(code: number | undefined): string {
  return code != null ? String(code) : EHR_NONE_VALUE
}

function isPracticeOrgTypeCode(typeCode: number): boolean {
  return typeCode === AUD_PRACTICE_CODE || typeCode === ENT_PRACTICE_CODE
}

function isNetworkOrgTypeCode(typeCode: number): boolean {
  return typeCode === NETWORK_CODE
}

type OrgFormProps = {
  mode: 'create' | 'edit'
  org?: OrgResponse
  onSuccess: () => void
  onCancel?: () => void
  /** Prefill create-mode type (e.g. from scenario wizard). */
  initialType?: number
  /**
   * Create-mode type options. When omitted, all creatable types.
   * A single option is shown as fixed type (not a free-text field).
   */
  allowedTypes?: readonly (typeof ORG_TYPES_CREATABLE)[number][]
  /** Create as a practice-group Network (from scenario; not a create-form checkbox). */
  initialIsPracticeGroup?: boolean
  /** Optional follow-up checklist shown above the form after a scenario pick. */
  followUps?: readonly string[]
}

export function OrgForm({
  mode,
  org,
  onSuccess,
  onCancel,
  initialType,
  allowedTypes,
  initialIsPracticeGroup = false,
  followUps,
}: OrgFormProps) {
  const client = useApiClient()
  const qc = useQueryClient()
  const typeOptions = allowedTypes ?? ORG_TYPES_CREATABLE
  const defaultType =
    initialType ??
    typeOptions.find((t) => t.key === 'aud_practice')?.code ??
    typeOptions[0]?.code ??
    2

  const createForm = useForm<CreateOrgFormValues>({
    resolver: zodResolver(createOrgFormSchema),
    defaultValues: {
      name: '',
      type: defaultType,
      slug: '',
      isHipaaCe: isPracticeOrgTypeCode(defaultType) || initialIsPracticeGroup,
      ehrPracticeId: '',
      isPracticeGroup: initialIsPracticeGroup,
    },
  })

  const editForm = useForm<OrgEditFormValues>({
    resolver: zodResolver(orgEditFormSchema),
    defaultValues:
      org != null
        ? {
            name: org.name,
            type: org.type,
            slug: org.slug,
            isHipaaCe: org.isHipaaCe,
            isPracticeGroup: org.isPracticeGroup,
          }
        : {
            name: '',
            type: 0,
            slug: '',
            isHipaaCe: false,
            isPracticeGroup: false,
          },
  })

  useEffect(() => {
    if (mode === 'edit' && org != null) {
      editForm.reset({
        name: org.name,
        type: org.type,
        slug: org.slug,
        isHipaaCe: org.isHipaaCe,
        isPracticeGroup: org.isPracticeGroup,
      })
    }
  }, [mode, org, editForm])

  const createMut = useMutation({
    mutationFn: (body: CreateOrgRequest) => client.orgs.create(body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['orgs'] })
      await qc.invalidateQueries({ queryKey: ['org-relationships'] })
      toast.success('Organization created.')
      onSuccess()
    },
    onError: () => {
      toast.error('Could not create organization.')
    },
  })

  const createType = useWatch({ control: createForm.control, name: 'type' })
  const editType = useWatch({ control: editForm.control, name: 'type' })

  const createIsPractice = useMemo(() => isPracticeOrgTypeCode(createType), [createType])
  const editIsPractice = useMemo(() => isPracticeOrgTypeCode(editType), [editType])
  const createIsNetwork = useMemo(() => isNetworkOrgTypeCode(createType), [createType])
  const editIsNetwork = useMemo(() => isNetworkOrgTypeCode(editType), [editType])

  const createIsPracticeGroup = createIsNetwork && initialIsPracticeGroup
  const editIsPracticeGroup = useWatch({ control: editForm.control, name: 'isPracticeGroup' }) === true
  const createLockHipaaCe = createIsPractice || createIsPracticeGroup
  const editLockHipaaCe = editIsPractice || (editIsNetwork && editIsPracticeGroup)

  useEffect(() => {
    if (createLockHipaaCe) {
      createForm.setValue('isHipaaCe', true)
    }
  }, [createLockHipaaCe, createForm])

  useEffect(() => {
    // Practice-group flag only applies to Networks; clear if type changes away.
    if (!createIsNetwork) {
      createForm.setValue('isPracticeGroup', false)
    } else if (initialIsPracticeGroup) {
      createForm.setValue('isPracticeGroup', true)
    }
  }, [createIsNetwork, initialIsPracticeGroup, createForm])

  useEffect(() => {
    if (editLockHipaaCe) {
      editForm.setValue('isHipaaCe', true)
    }
  }, [editLockHipaaCe, editForm])

  const editMut = useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: PatchOrgRequest }) =>
      client.orgs.update(slug, body),
    onSuccess: async (_, v) => {
      await qc.invalidateQueries({ queryKey: ['orgs'] })
      await qc.invalidateQueries({ queryKey: ['org', v.slug] })
      toast.success('Organization updated.')
      onSuccess()
    },
    onError: () => {
      toast.error('Could not update organization.')
    },
  })

  if (mode === 'create') {
    return (
      <form
        className="flex flex-col gap-4"
        onSubmit={createForm.handleSubmit((values) => {
          const body: CreateOrgRequest = {
            name: values.name,
            type: values.type,
            ...(values.slug != null && values.slug.length > 0 ? { slug: values.slug } : {}),
            ...(values.isHipaaCe != null ? { isHipaaCe: values.isHipaaCe } : {}),
            ...(values.ehrSystem != null ? { ehrSystem: values.ehrSystem } : {}),
            ...(values.ehrPracticeId != null && values.ehrPracticeId.trim() !== ''
              ? { ehrPracticeId: values.ehrPracticeId.trim() }
              : {}),
            ...(values.isPracticeGroup === true ? { isPracticeGroup: true } : {}),
          }
          createMut.mutate(body)
        }, createNotifyFormErrors(createForm))}
      >
        <FieldGroup>
          {followUps != null && followUps.length > 0 ? (
            <div className="bg-muted/40 rounded-md border px-3 py-2 text-sm">
              <p className="font-medium">After create</p>
              <ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-5">
                {followUps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <Field data-invalid={createForm.formState.errors.name != null}>
            <FieldLabel htmlFor="org-name">Name</FieldLabel>
            <Input id="org-name" autoComplete="organization" {...createForm.register('name')} />
            <FieldError
              errors={createForm.formState.errors.name ? [createForm.formState.errors.name] : []}
            />
          </Field>
          <Field data-invalid={createForm.formState.errors.type != null}>
            <FieldLabel>Type</FieldLabel>
            {typeOptions.length === 1 ? (
              <>
                <div
                  className="border-input bg-muted/30 flex h-9 w-full items-center rounded-md border px-3 text-sm"
                  aria-live="polite"
                >
                  {ORG_TYPE_BY_CODE.get(createType)?.name ?? typeOptions[0]!.name}
                </div>
                <FieldDescription>
                  Fixed by the scenario you selected.{' '}
                  {ORG_TYPE_BY_CODE.get(createType)?.description ?? ''}
                </FieldDescription>
              </>
            ) : (
              <>
                <Controller
                  control={createForm.control}
                  name="type"
                  render={({ field }) => (
                    <Select
                      value={String(field.value)}
                      onValueChange={(v) => field.onChange(Number(v))}
                    >
                      <FieldSelectTrigger className="w-full">
                        <SelectValue placeholder="Select organization type" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        {typeOptions.map((t) => (
                          <SelectItem key={t.code} value={String(t.code)}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldDescription>
                  {ORG_TYPE_BY_CODE.get(createType)?.description ??
                    'Choose the closest fit for this scenario.'}
                </FieldDescription>
              </>
            )}
            <FieldError
              errors={createForm.formState.errors.type ? [createForm.formState.errors.type] : []}
            />
          </Field>
          <Field data-invalid={createForm.formState.errors.slug != null}>
            <FieldLabel htmlFor="org-slug">Slug</FieldLabel>
            <div className="flex gap-2">
              <Input
                id="org-slug"
                {...createForm.register('slug')}
                placeholder="Optional — generated if empty"
              />
              <Button
                type="button"
                variant="secondary"
                onClick={() => createForm.setValue('slug', suggestClientSlug(12))}
              >
                Generate
              </Button>
            </div>
            <FieldDescription>
              1–24 letters or numbers. Leave blank to let the server assign one.
            </FieldDescription>
            <FieldError
              errors={createForm.formState.errors.slug ? [createForm.formState.errors.slug] : []}
            />
          </Field>
          {createIsPractice ? (
            <>
              <Field data-invalid={createForm.formState.errors.ehrSystem != null}>
                <FieldLabel>EHR system</FieldLabel>
                <Controller
                  control={createForm.control}
                  name="ehrSystem"
                  render={({ field }) => (
                    <Select
                      value={ehrSelectValue(field.value)}
                      onValueChange={(v) =>
                        field.onChange(v === EHR_NONE_VALUE ? undefined : Number(v))
                      }
                    >
                      <FieldSelectTrigger className="w-full">
                        <SelectValue placeholder="Not connected" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        <SelectItem value={EHR_NONE_VALUE}>Not connected</SelectItem>
                        {EHR_SYSTEMS.map((s) => (
                          <SelectItem key={s.code} value={String(s.code)}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError
                  errors={
                    createForm.formState.errors.ehrSystem
                      ? [createForm.formState.errors.ehrSystem]
                      : []
                  }
                />
              </Field>
              <Field data-invalid={createForm.formState.errors.ehrPracticeId != null}>
                <FieldLabel htmlFor="org-ehr-practice">EHR Practice ID</FieldLabel>
                <Input
                  id="org-ehr-practice"
                  {...createForm.register('ehrPracticeId')}
                  placeholder="Vendor tenant id from the EHR"
                />
                <FieldDescription>
                  Leave blank unless this org maps to a specific practice instance in the EHR. If
                  set, an EHR system must be selected.
                </FieldDescription>
                <FieldError
                  errors={
                    createForm.formState.errors.ehrPracticeId
                      ? [createForm.formState.errors.ehrPracticeId]
                      : []
                  }
                />
              </Field>
            </>
          ) : null}
          {createIsNetwork && initialIsPracticeGroup ? (
            <div className="bg-muted/40 rounded-md border px-3 py-2 text-sm">
              <p className="font-medium">Practice group</p>
              <p className="text-muted-foreground mt-1 text-xs leading-relaxed">
                This Network will be flagged as a practice group (one legal practice across multiple
                EHR instances). Create each EHR instance as a separate practice org and attach them
                with Portfolio.
              </p>
            </div>
          ) : null}
          <Field orientation="horizontal">
            <Controller
              control={createForm.control}
              name="isHipaaCe"
              render={({ field }) => (
                <Checkbox
                  id="org-ce"
                  checked={createLockHipaaCe ? true : field.value === true}
                  disabled={createLockHipaaCe}
                  onCheckedChange={(c) => field.onChange(c === true)}
                />
              )}
            />
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="org-ce">HIPAA covered entity</FieldLabel>
              {createIsPractice ? (
                <FieldDescription>
                  ENT/Audiology practices are always HIPAA covered entities.
                </FieldDescription>
              ) : null}
              {createIsPracticeGroup ? (
                <FieldDescription>
                  A practice group is one legal practice, so it is a HIPAA covered entity. Each EHR
                  instance is also created as a covered-entity practice org.
                </FieldDescription>
              ) : null}
            </div>
          </Field>
        </FieldGroup>
        <div className="flex justify-end gap-2">
          {onCancel != null ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" disabled={createMut.isPending}>
            {createMut.isPending ? PENDING_ACTION.create : 'Create'}
          </Button>
        </div>
      </form>
    )
  }

  if (org == null) {
    return null
  }

  const isPlatformOrg = org.type === PLATFORM_ORG_TYPE_CODE

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={editForm.handleSubmit((values) => {
        const body: PatchOrgRequest = {
          name: values.name,
          ...(!isPlatformOrg ? { type: values.type } : {}),
          slug: values.slug,
          isHipaaCe: values.isHipaaCe,
          isPracticeGroup: values.isPracticeGroup,
        }
        editMut.mutate({ slug: org.slug, body })
      }, createNotifyFormErrors(editForm))}
    >
      <FieldGroup>
        <Field data-invalid={editForm.formState.errors.name != null}>
          <FieldLabel htmlFor="edit-org-name">Name</FieldLabel>
          <Input id="edit-org-name" autoComplete="organization" {...editForm.register('name')} />
          <FieldError
            errors={editForm.formState.errors.name ? [editForm.formState.errors.name] : []}
          />
        </Field>
        <Field data-invalid={!isPlatformOrg && editForm.formState.errors.type != null}>
          <FieldLabel>Type</FieldLabel>
          {isPlatformOrg ? (
            <div className="text-sm font-medium">
              {ORG_TYPE_BY_CODE.get(org.type)?.name ?? String(org.type)}
            </div>
          ) : (
            <Controller
              control={editForm.control}
              name="type"
              render={({ field }) => (
                <Select
                  value={String(field.value)}
                  onValueChange={(v) => field.onChange(Number(v))}
                >
                  <FieldSelectTrigger className="w-full">
                    <SelectValue placeholder="Type" />
                  </FieldSelectTrigger>
                  <SelectContent>
                    {ORG_TYPES.map((t) => (
                      <SelectItem key={t.code} value={String(t.code)}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          )}
          <FieldError
            errors={editForm.formState.errors.type ? [editForm.formState.errors.type] : []}
          />
        </Field>
        <Field data-invalid={editForm.formState.errors.slug != null}>
          <FieldLabel htmlFor="edit-org-slug">Slug</FieldLabel>
          <Input id="edit-org-slug" {...editForm.register('slug')} />
          <FieldError
            errors={editForm.formState.errors.slug ? [editForm.formState.errors.slug] : []}
          />
        </Field>
        <Field orientation="horizontal">
          <Controller
            control={editForm.control}
            name="isHipaaCe"
            render={({ field }) => (
              <Checkbox
                id="edit-org-ce"
                checked={editLockHipaaCe ? true : field.value === true}
                disabled={editLockHipaaCe}
                onCheckedChange={(c) => field.onChange(c === true)}
              />
            )}
          />
          <div className="flex flex-col gap-1">
            <FieldLabel htmlFor="edit-org-ce">HIPAA covered entity</FieldLabel>
            {editIsPractice ? (
              <FieldDescription>
                ENT/Audiology practices are always HIPAA covered entities.
              </FieldDescription>
            ) : null}
            {editIsNetwork && editIsPracticeGroup ? (
              <FieldDescription>
                A practice group is one legal practice, so it is a HIPAA covered entity.
              </FieldDescription>
            ) : null}
          </div>
        </Field>
        {editIsNetwork ? (
          <Field orientation="horizontal">
            <Controller
              control={editForm.control}
              name="isPracticeGroup"
              render={({ field }) => (
                <Checkbox
                  id="edit-org-pg"
                  checked={field.value === true}
                  onCheckedChange={(c) => field.onChange(c === true)}
                />
              )}
            />
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="edit-org-pg">Practice group</FieldLabel>
              <FieldDescription>
                One legal practice across multiple EHR instances. Prefer creating this via the
                Practice group scenario; use this toggle only to correct an existing Network.
              </FieldDescription>
            </div>
          </Field>
        ) : null}
      </FieldGroup>
      <div className="flex justify-end gap-2">
        {onCancel != null ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={editMut.isPending}>
          {editMut.isPending ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </form>
  )
}
