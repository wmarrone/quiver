import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { createRptCohortRecomputeController } from '../controllers/rptCohortRecomputeController'
import { createRptController } from '../controllers/rptController'
import { requireFeature } from '../services/authz/featureGuards'

export function createRptRouter(dataSource: DataSource): ReturnType<typeof Router> {
  const r = Router()
  const guard = requireFeature(dataSource, 'org-admin.locations.manage')
  const c = createRptController(dataSource)
  const cohortRecompute = createRptCohortRecomputeController(dataSource)

  r.use(guard)
  r.get('/providers', c.listProviders)
  r.get('/provider-assignments/suggestions', c.getAssignmentSuggestions)
  r.post('/provider-assignments/suggestions/apply', c.applyAssignmentSuggestions)
  r.get('/provider-assignments', c.listAssignments)
  r.post('/provider-assignments', c.createAssignment)
  r.patch('/provider-assignments/:slug', c.patchAssignment)
  r.delete('/provider-assignments/:slug', c.removeAssignment)
  r.get('/location-monthly-hours', c.listLocationMonthlyHours)
  r.put('/location-monthly-hours/:locationSlug/:year/:month', c.putLocationMonthlyHours)
  r.post('/location-monthly-hours/recompute', c.recomputeLocationMonthlyHours)
  r.get('/patient-cohorts', c.listPatientCohortStatus)
  r.get('/patient-cohorts/rebuild-range', c.getPatientCohortRebuildRange)
  r.post('/patient-cohorts/recompute', cohortRecompute.start)
  r.get('/patient-cohorts/recomputes/:slug', cohortRecompute.status)

  return r
}
