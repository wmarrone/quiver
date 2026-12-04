import express from 'express'
import type { DataSource } from 'typeorm'
import { createOrgIntakeAssignmentController } from '../../controllers/orgIntakeAssignmentController'
import { createCdrRouter } from '../../routes/cdr'
import { AuditLogWriter } from '../../services/audit/AuditLogWriter'
import { requireOperator } from '../../services/authz/operatorAccess'
import type { Principal } from '../../types/principal'

export function buildCdrIntakeTestApp(opts: {
  dataSource: DataSource
  getPrincipal: () => Principal
  isViewEnabled: () => boolean
  shouldFailAudit: () => boolean
}): express.Express {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = opts.getPrincipal()
    const realWriter = new AuditLogWriter(opts.dataSource, () => req)
    req.audit = opts.shouldFailAudit()
      ? ({
          log: async () => {
            throw new Error('simulated audit outage')
          },
        } as unknown as AuditLogWriter)
      : realWriter
    next()
  })

  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: opts.dataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      isPatientIntakeViewEnabled: async () => opts.isViewEnabled(),
    }),
  )

  const assignCtrl = createOrgIntakeAssignmentController({
    dataSource: opts.dataSource,
    encryptedFields: {} as never,
  })
  const op = requireOperator()
  app.get('/api/orgs/:slug/intake-assignment', op, assignCtrl.get)
  app.post('/api/orgs/:slug/intake-assignment/propose', op, assignCtrl.propose)
  app.put('/api/orgs/:slug/intake-assignment', op, assignCtrl.upsert)
  app.delete('/api/orgs/:slug/intake-assignment', op, assignCtrl.remove)

  return app
}
