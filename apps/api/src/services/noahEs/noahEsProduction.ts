import type { DataSource } from 'typeorm'
import { getEnvName, getNoahEsHimsaTarget, getNoahEsOidcRedirectUri, getSpaBaseUrl } from '../../config/env'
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
  const target = getNoahEsHimsaTarget()
  return new NoahEsConnectionService({
    store: new TypeOrmNoahEsStore(deps.dataSource),
    cipher: noahEsFieldCipher(deps.encryptedFields),
    oidc: new NoahEsOidcClient({
      secrets: deps.secrets,
      envName,
      issuer: target.issuer,
      jwksUrl: target.jwksUrl,
      authorizeUrl: target.authorizeUrl,
      tokenUrl: target.tokenUrl,
      idpHosts: target.idpHosts,
    }),
    api: new NoahEsApiClient({
      secrets: deps.secrets,
      envName,
      tokenUrl: target.tokenUrl,
      idpHosts: target.idpHosts,
    }),
    pepper: () => loadNoahEsPepper(deps.secrets, envName),
    config: {
      idpHosts: target.idpHosts,
      apiHosts: target.apiHosts,
      portalHosts: target.portalHosts,
      redirectUri: getNoahEsOidcRedirectUri(),
      spaBaseUrl: getSpaBaseUrl(),
    },
  })
}
