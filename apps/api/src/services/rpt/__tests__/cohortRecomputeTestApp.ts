import express, { type Request } from 'express'
import type { Express } from 'express'
import { QueryFailedError } from 'typeorm'
import { AppDataSource } from '../../../db/data-source'
import { createAuditContextMiddleware } from '../../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../../middleware/orgContext'
import { createCdrRouter } from '../../../routes/cdr'
import { createRptRouter } from '../../../routes/rpt'
import { EncryptedFieldService } from '../../crypto/EncryptedFieldService'
import { PlatformSettingsService } from '../../platformSettings/PlatformSettingsService'
import type { Principal } from '../../../types/principal'

function makeApp(
  getPrincipal: () => Principal | undefined,
  audit: 'real' | 'missing' | 'throw',
): Express {
  const app = express()
  app.use(express.json())
  if (audit !== 'missing') app.use(createAuditContextMiddleware(AppDataSource))
  if (audit === 'throw') {
    app.use((req, _res, next) => {
      ;(req as Request).audit = {
        log: async () => {
          throw new Error('audit down')
        },
      } as unknown as Request['audit']
      next()
    })
  }
  app.use((req, _res, next) => {
    const principal = getPrincipal()
    if (principal != null) (req as Request).principal = principal
    next()
  })
  app.use(createOrgContextMiddleware(AppDataSource))
  app.use('/api/rpt', createRptRouter(AppDataSource))
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: AppDataSource,
      encryptedFields: new EncryptedFieldService({
        kms: { send: async () => ({}) } as never,
        keyArn: 'test-key',
        env: 'test',
      }),
      platformSettings: new PlatformSettingsService(AppDataSource),
    }),
  )
  return app
}

export function createCohortRecomputeApps(getPrincipal: () => Principal | undefined): {
  app: Express
  otherApp: Express
  missingAuditApp: Express
  throwingAuditApp: Express
} {
  return {
    app: makeApp(getPrincipal, 'real'),
    otherApp: makeApp(getPrincipal, 'real'),
    missingAuditApp: makeApp(getPrincipal, 'missing'),
    throwingAuditApp: makeApp(getPrincipal, 'throw'),
  }
}

export function mysqlDuplicateKeyError(): QueryFailedError {
  return new QueryFailedError('INSERT', [], { errno: 1062 } as never)
}
