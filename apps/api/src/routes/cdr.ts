import { Router } from 'express'
import type { DataSource } from 'typeorm'
import type { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { createCdrPatientController } from '../controllers/cdrPatientController'
import { createCdrInvoiceController } from '../controllers/cdrInvoiceController'
import { requireAnyFeatureOrOperator } from '../services/authz/featureGuards'
import { requireOperator } from '../services/authz/operatorAccess'
import type { SecretsLoader } from '../services/secrets/SecretsLoader'

export type MountCdrRoutesDeps = {
  dataSource: DataSource
  secrets: SecretsLoader
  secretsManagerClient: SecretsManagerClient
}

export function createCdrRouter(d: MountCdrRoutesDeps): ReturnType<typeof Router> {
  const r = Router()
  const read = requireAnyFeatureOrOperator(d.dataSource, [
    'cdr.clinical-review.read',
    'bullseye.viewer',
  ])
  const operator = requireOperator()
  const c = createCdrPatientController(d)
  const invoices = createCdrInvoiceController(d)
  r.get('/patients', read, c.list)
  r.get('/patients/:slug', read, c.get)
  r.get('/invoices', read, invoices.listInvoices)
  r.get('/invoices/:slug', read, invoices.getInvoice)
  r.get('/line-items', read, invoices.listLineItems)
  r.post('/patients/:slug/sync-clinical-measures', operator, c.syncClinicalMeasures)
  r.get('/clinical-measures-sync-runs/:runSlug', operator, c.getClinicalMeasuresSyncRun)
  return r
}
