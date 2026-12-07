import express from 'express'
import type { DataSource } from 'typeorm'
import { createQuestionnairesRouter } from '../../routes/questionnaires'
import { createWorkflowsRouter } from '../../routes/workflows'
import { AuditLogWriter } from '../../services/audit/AuditLogWriter'
import type { Principal } from '../../types/principal'

export function buildWorkflowsNonAssignableTestApp(opts: {
  dataSource: DataSource
  getPrincipal: () => Principal
}): express.Express {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    req.principal = opts.getPrincipal()
    req.audit = new AuditLogWriter(opts.dataSource, () => req)
    next()
  })
  app.use('/api/workflows', createWorkflowsRouter(opts.dataSource))
  app.use('/api/questionnaires', createQuestionnairesRouter(opts.dataSource))
  return app
}
