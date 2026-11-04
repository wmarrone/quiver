import { getCognitoAssistantAppClientId, getEnvName } from '../../config/env'
import { SecretsLoader } from '../secrets/SecretsLoader'
import type { CognitoAppClientCredentials } from './loadCognitoAppClient'

/** Client id from loaded assistant credentials, or null when none is configured. */
export function assistantClientIdFrom(creds: CognitoAppClientCredentials | null): string | null {
  if (creds == null || creds.clientId.length === 0) return null
  return creds.clientId
}

/**
 * Assistant Cognito app client id. The secret wins. `COGNITO_ASSISTANT_APP_CLIENT_ID`
 * is the fallback when the secret is missing or has no id.
 */
export async function resolveAssistantClientId(
  secrets: SecretsLoader,
  apiEnv: string = getEnvName(),
): Promise<string | null> {
  return assistantClientIdFrom(await loadCognitoAssistantAppClientCredentials(secrets, apiEnv))
}

/**
 * JSON in `quiver/{env}/cognito-assistant-app-client`: `{ clientId, clientSecret }`
 * or `{ client_id, client_secret }`. Local `COGNITO_ASSISTANT_APP_CLIENT_SECRET` is the fallback.
 */
export async function loadCognitoAssistantAppClientCredentials(
  secrets: SecretsLoader,
  apiEnv: string = getEnvName(),
): Promise<CognitoAppClientCredentials | null> {
  const fallbackId = getCognitoAssistantAppClientId()
  const fromEnv: CognitoAppClientCredentials | null =
    fallbackId == null
      ? null
      : {
          clientId: fallbackId,
          clientSecret:
            process.env.COGNITO_ASSISTANT_APP_CLIENT_SECRET != null &&
            process.env.COGNITO_ASSISTANT_APP_CLIENT_SECRET.length > 0
              ? process.env.COGNITO_ASSISTANT_APP_CLIENT_SECRET
              : null,
        }
  try {
    const j = await secrets.getJson<Record<string, unknown>>(
      SecretsLoader.secretNameCognitoAssistantAppClient(apiEnv),
    )
    const clientId =
      (typeof j['clientId'] === 'string' && j['clientId']) ||
      (typeof j['client_id'] === 'string' && j['client_id']) ||
      fromEnv?.clientId ||
      ''
    if (clientId.length === 0) return fromEnv
    const sec =
      (typeof j['clientSecret'] === 'string' && j['clientSecret']) ||
      (typeof j['client_secret'] === 'string' && j['client_secret']) ||
      null
    return {
      clientId,
      clientSecret: sec && sec.length > 0 ? sec : (fromEnv?.clientSecret ?? null),
    }
  } catch {
    return fromEnv
  }
}
