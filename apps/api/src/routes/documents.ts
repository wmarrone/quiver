import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createDocumentController } from '../controllers/documentController'
import { requireAnyFeature } from '../services/authz/featureGuards'
import type { DocumentStorageService } from '../services/documents/DocumentStorageService'

export function createDocumentsRouter(
  dataSource: DataSource,
  storage: DocumentStorageService,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createDocumentController(dataSource, storage)
  r.use(
    requireAnyFeature(dataSource, [
      'operational.facilities.manage',
      'operational.equipment.manage',
      'operational.staff.manage',
    ]),
  )
  r.get('/', c.list)
  r.post('/', c.create)
  r.get('/:slug', c.get)
  r.patch('/:slug', c.update)
  r.delete('/:slug', c.remove)
  r.post('/:slug/confirm', c.confirm)
  r.get('/:slug/content', c.content)
  r.get('/:slug/download-url', c.downloadUrl)
  return r
}
