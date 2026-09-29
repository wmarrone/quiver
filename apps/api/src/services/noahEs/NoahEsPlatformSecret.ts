import { SecretsLoader } from '../secrets/SecretsLoader'

export type NoahEsClientMaterial = {
  clientId: string
  clientSecret: string
}

/**
 * The platform client secret is missing, malformed, or issued for another target.
 * Quiver did not call HIMSA. The message never contains secret values.
 */
export class NoahEsClientSecretInvalid extends Error {
  readonly code = 'NOAH_ES_CLIENT_SECRET_INVALID'
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'NoahEsClientSecretInvalid'
  }
}

/**
 * Platform HIMSA client and the approval-token pepper.
 * Names only. Missing or malformed secrets fail the call. No env plaintext fallback.
 * HIMSA scopes a client id to one environment, so the secret names its target
 * and is refused unless that matches the selected target.
 */
export async function loadNoahEsClientMaterial(
  secrets: SecretsLoader,
  envName: string,
  target: string,
): Promise<NoahEsClientMaterial> {
  const name = SecretsLoader.secretNameHimsaNoahEsClient(envName)
  let json: { target?: unknown; clientId?: unknown; clientSecret?: unknown }
  try {
    json = await secrets.getJson(name)
  } catch (err) {
    throw new NoahEsClientSecretInvalid(`HIMSA NOAH ES client secret ${name} could not be read`, {
      cause: err,
    })
  }
  if (json == null || typeof json !== 'object') {
    throw new NoahEsClientSecretInvalid('HIMSA NOAH ES client secret is not a JSON object')
  }
  if (target.length === 0 || json.target !== target) {
    throw new NoahEsClientSecretInvalid(
      `HIMSA NOAH ES client secret target does not match HIMSA_NOAH_ES_TARGET "${target}"`,
    )
  }
  if (typeof json.clientId !== 'string' || json.clientId.length === 0) {
    throw new NoahEsClientSecretInvalid('HIMSA NOAH ES client secret is missing clientId')
  }
  if (typeof json.clientSecret !== 'string' || json.clientSecret.length === 0) {
    throw new NoahEsClientSecretInvalid('HIMSA NOAH ES client secret is missing clientSecret')
  }
  return { clientId: json.clientId, clientSecret: json.clientSecret }
}

export async function loadNoahEsPepper(secrets: SecretsLoader, envName: string): Promise<string> {
  const raw = await secrets.getSecretString(
    SecretsLoader.secretNameNoahEsApprovalTokenPepper(envName),
  )
  if (Buffer.byteLength(raw, 'utf8') < 32) {
    throw new Error('NOAH ES approval token pepper is too short')
  }
  return raw
}
