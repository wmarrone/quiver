import { CREDENTIAL_TYPES, type CredentialTypeKey } from '@quiver/types'
import { Field, FieldError, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'

type CredentialTypeSelectProps = {
  id: string
  value: string
  onChange: (value: CredentialTypeKey) => void
  errorMessage?: string
  /** Optional unknown-code label from an existing row (e.g. `Unknown (code 99)`). */
  unknownLabel?: string | null
  /** True on create (required); false on edit (legacy null rows remain blank unless changed). */
  required?: boolean
}

/**
 * Reusable credential-type picker over `CREDENTIAL_TYPES` (`Other` last, QVR-201 R2).
 */
export function CredentialTypeSelect({
  id,
  value,
  onChange,
  errorMessage,
  unknownLabel,
  required = true,
}: CredentialTypeSelectProps) {
  const placeholder = required
    ? 'Select credential type…'
    : unknownLabel != null
      ? unknownLabel
      : 'Not set'

  return (
    <Field data-invalid={errorMessage != null}>
      <FieldLabel htmlFor={id}>Credential type</FieldLabel>
      <Select value={value} onValueChange={(next) => onChange(next as CredentialTypeKey)}>
        <SelectTrigger id={id} aria-label="Credential type">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {CREDENTIAL_TYPES.map((t) => (
            <SelectItem key={t.key} value={t.key}>
              {t.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {errorMessage != null ? <FieldError errors={[{ message: errorMessage }]} /> : null}
    </Field>
  )
}
