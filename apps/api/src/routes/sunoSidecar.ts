import { Router, type Router as ExpressRouter } from 'express'
import type { DataSource } from 'typeorm'
import { createSunoSidecarClinicController } from '../controllers/sunoSidecarClinicController'

/**
 * Suno sidecar routes. Mounted at `/api/suno/sidecar`, so `/api/suno/clinic`
 * stays free for a Suno clinic resource. The principal stack has already
 * required a session. The gate on `/clinic` is org access for the linked
 * location, the same check the web app uses.
 */
export function createSunoSidecarRouter(dataSource: DataSource): ReturnType<typeof ExpressRouter> {
  const r = Router()
  const c = createSunoSidecarClinicController(dataSource)
  r.get('/clinic', c.clinic)
  return r
}
