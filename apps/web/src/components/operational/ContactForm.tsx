import { useCreateContactMutation, useUpdateContactMutation } from '@/hooks/useContacts'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type { ContactResponse, CreateContactRequest, PatchContactRequest } from '@quiver/types'
import { contactFormSchema, formatUsPhone } from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { FieldInput, FieldTextarea } from '@/components/forms/fieldControls'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { useForm, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type FormInput = z.input<typeof contactFormSchema>
type FormOutput = z.output<typeof contactFormSchema>

type ContactFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  contact: ContactResponse | null
  /** Prefills first name when creating (e.g. from a combobox search query). */
  initialName?: string
  /** Called after a successful create, before the dialog closes. */
  onCreated?: (contact: ContactResponse) => void
}

function emptyDefaults(initialName?: string): FormInput {
  return {
    prefix: '',
    firstName: initialName?.trim() ?? '',
    lastName: '',
    suffix: '',
    email: '',
    phone: '',
    phoneExt: '',
    title: '',
    notes: '',
  }
}

function fromContact(c: ContactResponse): FormInput {
  return {
    prefix: c.prefix ?? '',
    firstName: c.firstName,
    lastName: c.lastName,
    suffix: c.suffix ?? '',
    email: c.email ?? '',
    phone: formatUsPhone(c.phone),
    phoneExt: c.phoneExt ?? '',
    title: c.title ?? '',
    notes: c.notes ?? '',
  }
}

function emptyToNull(s: string | null | undefined): string | null {
  if (s == null) return null
  const t = s.trim()
  return t.length === 0 ? null : t
}

function toCreateBody(values: FormOutput): CreateContactRequest {
  return {
    prefix: emptyToNull(values.prefix),
    firstName: values.firstName,
    lastName: values.lastName,
    suffix: emptyToNull(values.suffix),
    email: values.email ?? null,
    phone: values.phone ?? null,
    phoneExt: values.phoneExt ?? null,
    title: values.title ?? null,
    notes: emptyToNull(values.notes),
  }
}

function toPatchBody(values: FormOutput): PatchContactRequest {
  return { ...toCreateBody(values) }
}

export function ContactForm({
  open,
  onOpenChange,
  contact,
  initialName,
  onCreated,
}: ContactFormProps) {
  const createMut = useCreateContactMutation()
  const updateMut = useUpdateContactMutation()

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(contactFormSchema) as Resolver<FormInput, unknown, FormOutput>,
    defaultValues: emptyDefaults(initialName),
  })

  useEffect(() => {
    if (!open) return
    form.reset(contact != null ? fromContact(contact) : emptyDefaults(initialName))
  }, [open, contact, initialName, form])

  async function onSubmit(values: FormOutput) {
    try {
      if (contact == null) {
        const created = await createMut.mutateAsync(toCreateBody(values))
        toast.success('Contact created.')
        onCreated?.(created)
      } else {
        await updateMut.mutateAsync({ slug: contact.slug, body: toPatchBody(values) })
        toast.success('Contact updated.')
      }
      onOpenChange(false)
    } catch {
      toast.error(contact == null ? 'Could not create contact.' : 'Could not update contact.')
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{contact == null ? 'Add contact' : 'Edit contact'}</DialogTitle>
          <DialogDescription>
            People used as owners, primary contacts, and assignees on contracts and licenses.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,0.7fr)_minmax(0,1.4fr)_minmax(0,1.4fr)_minmax(0,0.7fr)]">
              <Field>
                <FieldLabel>Prefix</FieldLabel>
                <FieldInput
                  placeholder="e.g. Dr."
                  autoComplete="honorific-prefix"
                  {...form.register('prefix')}
                />
              </Field>
              <Field data-invalid={form.formState.errors.firstName != null}>
                <FieldLabel>First name</FieldLabel>
                <FieldInput autoComplete="given-name" {...form.register('firstName')} />
                <FieldError
                  errors={form.formState.errors.firstName ? [form.formState.errors.firstName] : []}
                />
              </Field>
              <Field data-invalid={form.formState.errors.lastName != null}>
                <FieldLabel>Last name</FieldLabel>
                <FieldInput autoComplete="family-name" {...form.register('lastName')} />
                <FieldError
                  errors={form.formState.errors.lastName ? [form.formState.errors.lastName] : []}
                />
              </Field>
              <Field>
                <FieldLabel>Suffix</FieldLabel>
                <FieldInput
                  placeholder="e.g. Jr."
                  autoComplete="honorific-suffix"
                  {...form.register('suffix')}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel>Title</FieldLabel>
              <FieldInput autoComplete="organization-title" {...form.register('title')} />
            </Field>

            <Field>
              <FieldLabel>Email</FieldLabel>
              <FieldInput type="email" autoComplete="email" {...form.register('email')} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field>
                <FieldLabel>Phone</FieldLabel>
                <FieldInput type="tel" autoComplete="tel" {...form.register('phone')} />
              </Field>
              <Field data-invalid={form.formState.errors.phoneExt != null}>
                <FieldLabel>Ext</FieldLabel>
                <FieldInput
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="Optional"
                  autoComplete="tel-extension"
                  {...form.register('phoneExt')}
                />
                <FieldError
                  errors={form.formState.errors.phoneExt ? [form.formState.errors.phoneExt] : []}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={3} {...form.register('notes')} />
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending
                ? contact == null
                  ? PENDING_ACTION.create
                  : PENDING_ACTION.save
                : contact == null
                  ? 'Create contact'
                  : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
