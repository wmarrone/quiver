import type { DataSource } from 'typeorm'
import { getEnvName, getNoahEsHimsaTarget } from '../../config/env'
import type { EncryptedFieldService } from '../crypto/EncryptedFieldService'
import type { SecretsLoader } from '../secrets/SecretsLoader'
import { NoahEsApiClient } from './NoahEsApiClient'
import { NoahEsConnectionService, type NoahEsFieldCipher } from './noahEsConnectionService'
import { TypeOrmNoahEsStore } from './noahEsStore'

export function noahEsFieldCipher(fields: EncryptedFieldService): NoahEsFieldCipher {
  return {
    encrypt: (plaintext, purpose, subject) => fields.encrypt(plaintext, { purpose, subject }),
    decrypt: (ciphertext, purpose, subject) => fields.decrypt(ciphertext, { purpose, subject }),
  }
}

/**
 * Production HIMSA client loads client material only through SecretsLoader.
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
    api: new NoahEsApiClient({
      secrets: deps.secrets,
      envName,
      target: target.name,
      tokenUrl: target.tokenUrl,
      tokenHosts: target.tokenHosts,
    }),
    config: {
      apiBaseUrl: target.apiBaseUrl,
      apiHosts: target.apiHosts,
      portalHosts: target.portalHosts,
    },
  })
}
