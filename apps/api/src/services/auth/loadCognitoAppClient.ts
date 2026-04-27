import { SecretsLoader } from '../secrets/SecretsLoader'
import { getCognitoAppClientId, getEnvName } from '../../config/env'

export type CognitoAppClientCredentials = {
  clientId: string
  clientSecret: string | null
}

/**
 * JSON shape in `quiver/{env}/cognito-app-client`
 * (see docs/identity-and-auth-architecture.md §10.2).
 */
export async function loadCognitoAppClientCredentials(
  secrets: SecretsLoader,
  apiEnv: string = getEnvName(),
): Promise<CognitoAppClientCredentials> {
  const fallbackId = getCognitoAppClientId()
  const fromEnv: CognitoAppClientCredentials = {
    clientId: fallbackId,
    clientSecret:
      process.env.COGNITO_APP_CLIENT_SECRET && process.env.COGNITO_APP_CLIENT_SECRET.length > 0
        ? process.env.COGNITO_APP_CLIENT_SECRET
        : null,
  }
  try {
    const j = await secrets.getJson<Record<string, unknown>>(
      SecretsLoader.secretNameCognitoAppClient(apiEnv),
    )
    const clientId =
      (typeof j['clientId'] === 'string' && j['clientId']) ||
      (typeof j['client_id'] === 'string' && j['client_id']) ||
      fromEnv.clientId
    const sec =
      (typeof j['clientSecret'] === 'string' && j['clientSecret']) ||
      (typeof j['client_secret'] === 'string' && j['client_secret']) ||
      null
    return {
      clientId,
      clientSecret: sec && sec.length > 0 ? sec : fromEnv.clientSecret,
    }
  } catch {
    return fromEnv
  }
}
