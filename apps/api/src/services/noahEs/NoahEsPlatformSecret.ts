import { SecretsLoader } from '../secrets/SecretsLoader'

export type NoahEsClientMaterial = {
  clientId: string
  clientSecret: string
}

/**
 * Platform HIMSA client and the approval-token pepper.
 * Names only. Missing or malformed secrets fail the call. No env plaintext fallback.
 */
export async function loadNoahEsClientMaterial(
  secrets: SecretsLoader,
  envName: string,
): Promise<NoahEsClientMaterial> {
  const json = await secrets.getJson<{ clientId?: unknown; clientSecret?: unknown }>(
    SecretsLoader.secretNameHimsaNoahEsClient(envName),
  )
  if (typeof json.clientId !== 'string' || json.clientId.length === 0) {
    throw new Error('HIMSA NOAH ES client secret is missing clientId')
  }
  if (typeof json.clientSecret !== 'string' || json.clientSecret.length === 0) {
    throw new Error('HIMSA NOAH ES client secret is missing clientSecret')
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
