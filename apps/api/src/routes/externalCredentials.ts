import { Router } from 'express'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import type { DataSource } from 'typeorm'
import { createExternalCredentialController } from '../controllers/externalCredentialController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'
import type { SecretsLoader } from '../services/secrets/SecretsLoader'

export type ExternalCredentialsRouterDeps = {
  dataSource: DataSource
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
}

export function createExternalCredentialsRouter(
  deps: ExternalCredentialsRouterDeps,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createExternalCredentialController(deps)
  r.use(
    requireAnyFeatureOrOperator(deps.dataSource, [
      'operational.facilities.manage',
      'operational.equipment.manage',
    ]),
  )
  r.get('/', c.list)
  r.post('/', c.create)
  r.patch('/:slug', c.update)
  r.put('/:slug/secret', c.rotateSecret)
  r.get('/:slug/rotations', c.listRotations)
  r.post('/:slug/reveal', c.reveal)
  r.delete('/:slug', c.remove)
  return r
}
