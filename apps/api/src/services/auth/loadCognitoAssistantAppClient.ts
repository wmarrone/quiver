import { getCognitoAssistantAppClientId, getEnvName } from '../../config/env'
import { SecretsLoader } from '../secrets/SecretsLoader'
import type { CognitoAppClientCredentials } from './loadCognitoAppClient'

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
