import { CopyableField } from '@/components/common/CopyableField'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainProviderTypeValue } from '@quiver/types'
import { DEFAULT_OIDC_AUTHORIZE_SCOPES } from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { useQuery } from '@tanstack/react-query'
import { Info } from 'lucide-react'

const GOOGLE_OIDC_ISSUER = 'https://accounts.google.com'

type FederatedOidcSetupGuideProps = {
  providerType: AuthDomainProviderTypeValue
}

export function FederatedOidcSetupGuide({ providerType }: FederatedOidcSetupGuideProps) {
  const client = useApiClient()
  const hintsQuery = useQuery({
    queryKey: ['auth-domains', 'setup-hints'],
    queryFn: () => client.authDomains.getSetupHints(),
    staleTime: 60_000,
  })

  const redirectUri = hintsQuery.data?.cognitoIdpRedirectUri
  const title =
    providerType === 'microsoft_entra' ? 'Microsoft Entra setup' : 'Google Workspace setup'

  return (
    <Alert>
      <Info aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          Register an OAuth application at your identity provider, then paste the Client ID and
          secret into the fields below. Quiver uses AWS Cognito as the OAuth broker — the redirect
          URI belongs on Cognito, not on the Quiver API.
        </p>
        {hintsQuery.isError ? (
          <p className="text-destructive text-sm">
            Could not load the Cognito redirect URI. Refresh the page or check operator access.
          </p>
        ) : redirectUri != null ? (
          <CopyableField
            id="idp-redirect-uri"
            label="Redirect URI (register on your IdP)"
            value={redirectUri}
          />
        ) : (
          <p className="text-muted-foreground text-sm">Loading redirect URI…</p>
        )}
        {providerType === 'microsoft_entra' ? (
          <EntraSteps redirectUri={redirectUri} />
        ) : (
          <GoogleSteps redirectUri={redirectUri} />
        )}
      </AlertDescription>
    </Alert>
  )
}

function EntraSteps({ redirectUri }: { redirectUri: string | undefined }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-sm">
      <li>
        In Microsoft Entra admin center, create an <strong>App registration</strong> (or use an
        existing one).
      </li>
      <li>
        Open <strong>Authentication</strong> → <strong>Add a platform</strong> →{' '}
        <strong>Web</strong>. Add the redirect URI above
        {redirectUri != null ? '' : ' (shown when loaded)'}.
        <span className="text-muted-foreground">
          {' '}
          Do not use the Quiver API <span className="font-mono">/auth/callback</span> URL here.
        </span>
      </li>
      <li>
        Under <strong>Certificates &amp; secrets</strong>, create a client secret and copy its value
        (shown once).
      </li>
      <li>
        Set the OIDC issuer below to{' '}
        <span className="font-mono">
          https://login.microsoftonline.com/&#123;tenant-id&#125;/v2.0
        </span>
        . The <span className="font-mono">/v2.0</span> suffix is required.
      </li>
      <li>
        Use scopes <span className="font-mono">{DEFAULT_OIDC_AUTHORIZE_SCOPES}</span> (default
        below).
      </li>
    </ol>
  )
}

function GoogleSteps({ redirectUri }: { redirectUri: string | undefined }) {
  return (
    <ol className="list-decimal space-y-2 pl-5 text-sm">
      <li>
        In Google Cloud Console, create an OAuth 2.0 client (application type{' '}
        <strong>Web application</strong>).
      </li>
      <li>
        Add the redirect URI above{redirectUri != null ? '' : ' (shown when loaded)'} under{' '}
        <strong>Authorized redirect URIs</strong>.
        <span className="text-muted-foreground">
          {' '}
          Do not use the Quiver API <span className="font-mono">/auth/callback</span> URL here.
        </span>
      </li>
      <li>
        The OIDC issuer is fixed at <span className="font-mono">{GOOGLE_OIDC_ISSUER}</span>{' '}
        (optional in the form below).
      </li>
      <li>
        Use scopes <span className="font-mono">{DEFAULT_OIDC_AUTHORIZE_SCOPES}</span> (default
        below).
      </li>
    </ol>
  )
}
