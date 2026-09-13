import { createNotifyFormErrors } from '@/lib/formErrors'
import { useApiClient } from '@/providers/ApiClientProvider'
import { ApiError } from '@quiver/api-client'
import type { OrgResponse } from '@quiver/types'
import { EHR_SYSTEMS, ehrBindingFormSchema, type EhrBindingFormValues } from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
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
import { Controller, useForm } from 'react-hook-form'
import { useEffect } from 'react'
import { toast } from 'sonner'

const EHR_NONE_VALUE = '__none__'
const SUNO_EHR_CODE = EHR_SYSTEMS.find((s) => s.key === 'suno')!.code

function ehrSelectValue(code: number | undefined): string {
  return code != null ? String(code) : EHR_NONE_VALUE
}

type EhrBindingDialogProps = {
  org: OrgResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function EhrBindingDialog({ org, open, onOpenChange }: EhrBindingDialogProps) {
  const client = useApiClient()
  const qc = useQueryClient()

  const form = useForm<EhrBindingFormValues>({
    resolver: zodResolver(ehrBindingFormSchema),
    defaultValues: {
      ehrSystem: org.ehrSystem ?? SUNO_EHR_CODE,
      ehrPracticeId: org.ehrPracticeId ?? '',
    },
  })

  useEffect(() => {
    if (!open) return
    form.reset({
      ehrSystem: org.ehrSystem ?? SUNO_EHR_CODE,
      ehrPracticeId: org.ehrPracticeId ?? '',
    })
  }, [open, org.ehrSystem, org.ehrPracticeId, form])

  const saveMut = useMutation({
    mutationFn: (values: EhrBindingFormValues) => {
      const ehrPracticeId = values.ehrPracticeId.trim()
      if (values.ehrSystem == null) {
        return client.orgs.update(org.slug, { ehrSystem: null, ehrPracticeId: null })
      }
      return client.orgs.update(org.slug, {
        ehrSystem: values.ehrSystem,
        ehrPracticeId,
      })
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['org', org.slug] })
      await qc.invalidateQueries({ queryKey: ['orgs'] })
      await qc.invalidateQueries({ queryKey: ['orgEhrConnection', org.slug] })
      toast.success('EHR binding saved.')
      onOpenChange(false)
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.detail : undefined
      toast.error(detail != null && detail.length > 0 ? detail : 'Could not save EHR binding.')
      if (err instanceof ApiError && err.status === 409 && err.detail != null) {
        form.setError('ehrPracticeId', { type: 'server', message: err.detail })
      }
    },
  })

  const ehrSystem = form.watch('ehrSystem')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit(
            (values) => saveMut.mutate(values),
            createNotifyFormErrors(form),
          )}
        >
          <DialogHeader>
            <DialogTitle>EHR binding</DialogTitle>
            <DialogDescription>
              Links this practice organization to an EHR tenant. Configure the API bearer token
              separately after saving.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field data-invalid={form.formState.errors.ehrSystem != null}>
              <FieldLabel>EHR system</FieldLabel>
              <Controller
                control={form.control}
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
                errors={form.formState.errors.ehrSystem ? [form.formState.errors.ehrSystem] : []}
              />
            </Field>
            <Field data-invalid={form.formState.errors.ehrPracticeId != null}>
              <FieldLabel htmlFor="ehr-binding-practice-id">EHR Practice ID</FieldLabel>
              <Input
                id="ehr-binding-practice-id"
                {...form.register('ehrPracticeId')}
                placeholder="Vendor tenant id from the EHR"
                disabled={ehrSystem == null}
              />
              <FieldDescription>
                {ehrSystem == null
                  ? 'Select an EHR system to enter an EHR Practice ID.'
                  : 'Tenant or practice instance id for this organization in the selected EHR.'}
              </FieldDescription>
              <FieldError
                errors={
                  form.formState.errors.ehrPracticeId ? [form.formState.errors.ehrPracticeId] : []
                }
              />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveMut.isPending}>
              {saveMut.isPending ? <Spinner className="mr-2 size-4" /> : null}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
