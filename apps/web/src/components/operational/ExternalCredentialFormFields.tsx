import { FieldControlBind, FieldInput, FieldTextarea } from '@/components/forms/fieldControls'
import { ApiError } from '@quiver/api-client'
import { Field, FieldError, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@quiver/core-ui/components/ui/input-group'
import { Eye, EyeOff } from 'lucide-react'
import type { FieldErrors, UseFormRegister } from 'react-hook-form'

export function emptyToNull(s: string | null | undefined): string | null {
  if (s == null) return null
  const t = s.trim()
  return t.length === 0 ? null : t
}

/**
 * Formats credential create/update API failures with an actionable message on 400
 * (including required-type deploy skew windows, QVR-201 Bob 3).
 */
export function actionableCredentialError(e: unknown, fallback: string): string {
  if (e instanceof ApiError) {
    if (e.detail != null && e.detail.trim().length > 0) return e.detail
    if (e.status === 400) {
      return `${e.title}. Refresh the page and verify all required fields (including Credential type).`
    }
    return e.title
  }
  return fallback
}

type CreateLikeValues = {
  credentialType: string
  label: string
  portalUrl?: string
  username?: string
  password: string
  notes?: string
}

type EditLikeValues = {
  credentialType?: string
  label: string
  portalUrl?: string
  username?: string
  notes?: string
}

export function ExternalCredentialCreateTextFields({
  register,
  errors,
  showPassword,
  onTogglePassword,
}: {
  register: UseFormRegister<CreateLikeValues>
  errors: FieldErrors<CreateLikeValues>
  showPassword: boolean
  onTogglePassword: () => void
}) {
  return (
    <>
      <Field data-invalid={errors.label != null}>
        <FieldLabel>Description</FieldLabel>
        <FieldInput placeholder="Warranty portal" autoComplete="off" {...register('label')} />
        <FieldError errors={errors.label ? [errors.label] : []} />
      </Field>
      <Field>
        <FieldLabel>Portal URL</FieldLabel>
        <FieldInput placeholder="https://" autoComplete="off" {...register('portalUrl')} />
      </Field>
      <Field>
        <FieldLabel>Username</FieldLabel>
        <FieldInput autoComplete="off" {...register('username')} />
      </Field>
      <Field data-invalid={errors.password != null}>
        <FieldLabel>Password</FieldLabel>
        <FieldControlBind>
          {(control) => (
            <InputGroup>
              <InputGroupInput
                {...control}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                {...register('password')}
              />
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  type="button"
                  size="icon-xs"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                  onClick={onTogglePassword}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          )}
        </FieldControlBind>
        <FieldError errors={errors.password ? [errors.password] : []} />
      </Field>
      <Field>
        <FieldLabel>Notes</FieldLabel>
        <FieldTextarea rows={2} {...register('notes')} />
      </Field>
    </>
  )
}

export function ExternalCredentialEditTextFields({
  register,
  errors,
}: {
  register: UseFormRegister<EditLikeValues>
  errors: FieldErrors<EditLikeValues>
}) {
  return (
    <>
      <Field data-invalid={errors.label != null}>
        <FieldLabel>Label</FieldLabel>
        <FieldInput autoComplete="off" {...register('label')} />
        <FieldError errors={errors.label ? [errors.label] : []} />
      </Field>
      <Field>
        <FieldLabel>Portal URL</FieldLabel>
        <FieldInput placeholder="https://" autoComplete="off" {...register('portalUrl')} />
      </Field>
      <Field>
        <FieldLabel>Username</FieldLabel>
        <FieldInput autoComplete="off" {...register('username')} />
      </Field>
      <Field>
        <FieldLabel>Notes</FieldLabel>
        <FieldTextarea rows={2} {...register('notes')} />
      </Field>
    </>
  )
}
