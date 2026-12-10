import express from 'express'
import type { DataSource } from 'typeorm'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createDocumentsRouter } from '../../routes/documents'
import { createVendorContractsRouter } from '../../routes/vendorContracts'
import type { DocumentStorageService } from '../../services/documents/DocumentStorageService'
import type { Principal } from '../../types/principal'

export function buildIwmsDocsTestApp(
  dataSource: DataSource,
  getPrincipal: () => Principal,
  storage: DocumentStorageService,
): express.Express {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(dataSource))
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: Principal }).principal = { ...getPrincipal() }
    next()
  })
  app.use(createOrgContextMiddleware(dataSource))
  app.use('/api/documents', createDocumentsRouter(dataSource, storage))
  app.use('/api/vendor-contracts', createVendorContractsRouter(dataSource))
  return app
}
