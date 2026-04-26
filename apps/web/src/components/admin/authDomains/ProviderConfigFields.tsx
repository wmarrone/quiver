import { isCognitoNative, isOidcProvider, isSamlProvider } from '@/lib/authDomainProviders'
import type { AuthDomainProviderTypeValue, CreateAuthDomainFormValues } from '@quiver/types'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { Controller, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form'

type ProviderConfigFieldsProps = {
  providerType: AuthDomainProviderTypeValue
  register: UseFormRegister<CreateAuthDomainFormValues>
  control: Control<CreateAuthDomainFormValues>
  errors: FieldErrors<CreateAuthDomainFormValues>
  /** Hides the client_secret input when editing (writes are explicit via Rotate). */
  clientSecretMode?: 'required' | 'optional' | 'hidden'
  idPrefix?: string
}

/**
 * Provider-type-conditional fieldset shared by the create wizard and edit dialog.
 * Generic enough to drive both via a shared field schema in `@quiver/types`.
 */
export function ProviderConfigFields({
  providerType,
  register,
  control,
  errors,
  clientSecretMode = 'required',
  idPrefix = 'pc',
}: ProviderConfigFieldsProps) {
  if (isCognitoNative(providerType)) {
    return (
      <p className="text-muted-foreground text-sm">
        Cognito-native providers use the user pool's built-in directory. No identity provider
        configuration is needed.
      </p>
    )
  }

  if (isOidcProvider(providerType)) {
    return (
      <FieldGroup>
        <Field data-invalid={errors.clientId != null}>
          <FieldLabel htmlFor={`${idPrefix}-client-id`}>Client ID</FieldLabel>
          <Input id={`${idPrefix}-client-id`} {...register('clientId')} autoComplete="off" />
          <FieldError errors={errors.clientId ? [errors.clientId] : []} />
        </Field>
        {clientSecretMode !== 'hidden' ? (
          <Field data-invalid={errors.clientSecret != null}>
            <FieldLabel htmlFor={`${idPrefix}-client-secret`}>
              Client secret{clientSecretMode === 'optional' ? ' (leave blank to keep)' : ''}
            </FieldLabel>
            <Input
              id={`${idPrefix}-client-secret`}
              type="password"
              autoComplete="off"
              {...register('clientSecret')}
            />
            <FieldDescription>
              Stored encrypted in AWS Secrets Manager. Never displayed back to the UI.
            </FieldDescription>
            <FieldError errors={errors.clientSecret ? [errors.clientSecret] : []} />
          </Field>
        ) : null}
        <Field data-invalid={errors.oidcIssuer != null}>
          <FieldLabel htmlFor={`${idPrefix}-oidc-issuer`}>
            OIDC issuer
            {providerType === 'microsoft_entra' ? '' : ' (optional)'}
          </FieldLabel>
          <Input
            id={`${idPrefix}-oidc-issuer`}
            placeholder="https://login.example.com/"
            {...register('oidcIssuer')}
          />
          <FieldError errors={errors.oidcIssuer ? [errors.oidcIssuer] : []} />
        </Field>
        <Field data-invalid={errors.authorizeScopes != null}>
          <FieldLabel htmlFor={`${idPrefix}-authorize-scopes`}>
            Authorize scopes (optional)
          </FieldLabel>
          <Input
            id={`${idPrefix}-authorize-scopes`}
            placeholder="openid email profile"
            {...register('authorizeScopes')}
          />
          <FieldDescription>Space-separated. Defaults to openid email profile.</FieldDescription>
          <FieldError errors={errors.authorizeScopes ? [errors.authorizeScopes] : []} />
        </Field>
      </FieldGroup>
    )
  }

  if (isSamlProvider(providerType)) {
    return (
      <FieldGroup>
        <Field data-invalid={errors.metadataUrl != null}>
          <FieldLabel htmlFor={`${idPrefix}-metadata-url`}>Metadata URL</FieldLabel>
          <Input
            id={`${idPrefix}-metadata-url`}
            placeholder="https://idp.example.com/metadata.xml"
            {...register('metadataUrl')}
          />
          <FieldDescription>Either the metadata URL or pasted XML is required.</FieldDescription>
          <FieldError errors={errors.metadataUrl ? [errors.metadataUrl] : []} />
        </Field>
        <Field data-invalid={errors.metadataXml != null}>
          <FieldLabel htmlFor={`${idPrefix}-metadata-xml`}>Or paste metadata XML</FieldLabel>
          <Textarea
            id={`${idPrefix}-metadata-xml`}
            rows={6}
            spellCheck={false}
            {...register('metadataXml')}
          />
          <FieldError errors={errors.metadataXml ? [errors.metadataXml] : []} />
        </Field>
        <Field orientation="horizontal">
          <Controller
            control={control}
            name="idpSignout"
            render={({ field }) => (
              <Switch
                id={`${idPrefix}-idp-signout`}
                checked={field.value === true}
                onCheckedChange={(c) => field.onChange(c === true)}
              />
            )}
          />
          <FieldLabel htmlFor={`${idPrefix}-idp-signout`}>Enable IdP-initiated sign-out</FieldLabel>
        </Field>
      </FieldGroup>
    )
  }

  return null
}
