import type { DataSource } from 'typeorm'
import {
  getEnvName,
  getHimsaNoahEsApiHostAllowlist,
  getHimsaNoahEsIdpHostAllowlist,
  getHimsaNoahEsOidcAuthorizeUrl,
  getHimsaNoahEsOidcIssuer,
  getHimsaNoahEsOidcJwksUrl,
  getHimsaNoahEsOidcTokenUrl,
  getHimsaNoahEsPortalHostAllowlist,
  getHimsaNoahEsRedirectUri,
  getSpaBaseUrl,
} from '../../config/env'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import { NoahEsApiClient } from './NoahEsApiClient'
import { NoahEsOidcClient } from './NoahEsOidcClient'
import { loadNoahEsPepper } from './NoahEsPlatformSecret'
import { NoahEsConnectionService, type NoahEsFieldCipher } from './noahEsConnectionService'
import { TypeOrmNoahEsStore } from './noahEsStore'

export function noahEsFieldCipher(fields: EncryptedFieldService): NoahEsFieldCipher {
  return {
    encrypt: (plaintext, purpose, subject) => fields.encrypt(plaintext, { purpose, subject }),
    decrypt: (ciphertext, purpose, subject) => fields.decrypt(ciphertext, { purpose, subject }),
  }
}

/**
 * Production HIMSA clients load client material only through SecretsLoader.
 * Tests construct `NoahEsConnectionService` with fakes and do not call this.
 */
export function createProductionNoahEsService(deps: {
  dataSource: DataSource
  secrets: SecretsLoader
  encryptedFields: EncryptedFieldService
}): NoahEsConnectionService {
  const envName = getEnvName()
  return new NoahEsConnectionService({
    store: new TypeOrmNoahEsStore(deps.dataSource),
    cipher: noahEsFieldCipher(deps.encryptedFields),
    oidc: new NoahEsOidcClient({
      secrets: deps.secrets,
      envName,
      issuer: getHimsaNoahEsOidcIssuer(),
      jwksUrl: getHimsaNoahEsOidcJwksUrl(),
      authorizeUrl: getHimsaNoahEsOidcAuthorizeUrl(),
      tokenUrl: getHimsaNoahEsOidcTokenUrl(),
      idpHosts: getHimsaNoahEsIdpHostAllowlist(),
    }),
    api: new NoahEsApiClient({
      secrets: deps.secrets,
      envName,
      tokenUrl: getHimsaNoahEsOidcTokenUrl(),
      idpHosts: getHimsaNoahEsIdpHostAllowlist(),
    }),
    pepper: () => loadNoahEsPepper(deps.secrets, envName),
    config: {
      idpHosts: getHimsaNoahEsIdpHostAllowlist(),
      apiHosts: getHimsaNoahEsApiHostAllowlist(),
      portalHosts: getHimsaNoahEsPortalHostAllowlist(),
      redirectUri: getHimsaNoahEsRedirectUri(),
      spaBaseUrl: getSpaBaseUrl(),
    },
  })
}
