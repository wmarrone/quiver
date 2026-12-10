import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { computeMappingImpact } from '@quiver/definitions'
import { mappingImpactQuerySchema } from '@quiver/types'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseQuery } from '../util/zodBody'
import { createCdrPatientController } from '../controllers/cdrPatientController'
import { createCdrAppointmentTypeController } from '../controllers/cdrAppointmentTypeController'
import { createCdrFeeMappingController } from '../controllers/cdrFeeMappingController'
import { createCdrAdjustmentTypeMappingController } from '../controllers/cdrAdjustmentTypeMappingController'
import { createCdrEhrUserController } from '../controllers/cdrEhrUserController'
import { createCdrEhrListController } from '../controllers/cdrEhrListController'
import { createCdrInboundDropController } from '../controllers/cdrInboundDropController'
import { createSageExportAllowlistController } from '../controllers/sageExportAllowlistController'
import { createCdrInvoiceController } from '../controllers/cdrInvoiceController'
import { createCdrPaymentController } from '../controllers/cdrPaymentController'
import { createCdrVisitController } from '../controllers/cdrVisitController'
import { createCdrNoahReviewController } from '../controllers/cdrNoahReviewController'
import { createCdrNoahDeletedController } from '../controllers/cdrNoahDeletedController'
import { createCarePresenterSessionController } from '../controllers/carePresenterSessionController'
import { createCareVisitWorkspaceController } from '../controllers/careVisitWorkspaceController'
import { createCdrLaunchLookupController } from '../controllers/cdrLaunchLookupController'
import { createUnaidedResultsController } from '../controllers/unaidedResultsController'
import { createCdrIntakeController } from '../controllers/cdrIntakeController'
import type { PatientIntakeViewGate } from '../services/cdr/intake/patientIntakeViewGate'
import {
  createCarePresenterService,
  type CarePresenterService,
} from '../services/carePresenter/carePresenterService'
import { createTypeormCarePresenterStore } from '../services/carePresenter/typeormCarePresenterStore'
import {
  createCareVisitWorkspaceGate,
  type CareVisitWorkspaceGate,
} from '../services/careVisitWorkspace/careVisitWorkspaceGate'
import {
  createCareVisitWorkspaceService,
  type CareVisitWorkspaceService,
} from '../services/careVisitWorkspace/careVisitWorkspaceService'
import { createTypeormCareVisitWorkspaceStore } from '../services/careVisitWorkspace/typeormCareVisitWorkspaceStore'
import {
  createCdrLaunchLookupService,
  type CdrLaunchLookupService,
} from '../services/cdr/launchLookup/cdrLaunchLookupService'
import { createTypeormCdrLaunchLookupStore } from '../services/cdr/launchLookup/typeormCdrLaunchLookupStore'
import { createTypeormUnaidedResultsStore } from '../services/unaidedResults/typeormUnaidedResultsStore'
import {
  createUnaidedResultsService,
  type UnaidedResultsService,
} from '../services/unaidedResults/unaidedResultsService'
import { requireAnyFeature, requireFeature } from '../services/authz/featureGuards'
import { requireOperator } from '../services/authz/operatorAccess'
import { requirePhiAccess } from '../services/authz/withinOrg'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'
import type { SunoSplitObjectStore } from '../services/cdr/sunoSplit/sunoSplitPorts'

export type MountCdrRoutesDeps = {
  dataSource: DataSource
  encryptedFields: EncryptedFieldService
  platformSettings: PlatformSettingsService
  inboundInboxStore?: SunoSplitObjectStore | null
  /** Test seam. Production builds the TypeORM-backed service. */
  carePresenterService?: CarePresenterService
  /** Test seam. Production builds the TypeORM-backed workspace service. */
  careVisitWorkspaceService?: CareVisitWorkspaceService
  /** Test seam. Production builds the TypeORM-backed unaided results service (QVR-224). */
  unaidedResultsService?: UnaidedResultsService
  /** Test seam. Production builds the TypeORM-backed launch lookup service (QVR-245). */
  cdrLaunchLookupService?: CdrLaunchLookupService
  /** Test seam. Production reads DB-only `platform.care_visit_workspace` (BH268P-1). */
  isCareVisitWorkspaceEnabled?: CareVisitWorkspaceGate
  /** Test seam. Production reads DB-only `platform.patient_intake_view_enabled` (QVR-45 / QVR-221). */
  isPatientIntakeViewEnabled?: PatientIntakeViewGate
}

export function createCdrRouter(d: MountCdrRoutesDeps): ReturnType<typeof Router> {
  const r = Router()
  const read = requireAnyFeature(d.dataSource, ['cdr.clinical-review.read', 'bullseye.viewer'])
  const noahRead = requireFeature(d.dataSource, 'cdr.clinical-review.read')
  const phi = requirePhiAccess()
  const operator = requireOperator()
  const orgAdmin = requireAnyFeature(d.dataSource, [
    'org-admin.users.manage',
    'org-admin.locations.manage',
  ])
  const c = createCdrPatientController(d)
  const appointmentTypes = createCdrAppointmentTypeController(d.dataSource)
  const feeMappings = createCdrFeeMappingController(d.dataSource)
  const adjustmentTypeMappings = createCdrAdjustmentTypeMappingController(d.dataSource)
  const ehrUsers = createCdrEhrUserController(d.dataSource)
  const ehrLists = createCdrEhrListController(d.dataSource)
  const inboundDrops = createCdrInboundDropController(
    d.dataSource,
    d.platformSettings,
    d.inboundInboxStore,
  )
  const sageAllowlist = createSageExportAllowlistController(d.dataSource)
  const invoices = createCdrInvoiceController(d)
  const payments = createCdrPaymentController(d)
  const visits = createCdrVisitController(d)
  const noah = createCdrNoahReviewController(d.dataSource)
  const noahDeleted = createCdrNoahDeletedController(d)
  const workspaceGate = d.isCareVisitWorkspaceEnabled ?? createCareVisitWorkspaceGate(d.dataSource)
  const presenter = createCarePresenterSessionController(
    d.carePresenterService ??
      createCarePresenterService(createTypeormCarePresenterStore(d.dataSource)),
    workspaceGate,
  )
  const workspace = createCareVisitWorkspaceController(
    d.careVisitWorkspaceService ??
      createCareVisitWorkspaceService(createTypeormCareVisitWorkspaceStore(d.dataSource)),
    workspaceGate,
  )
  const launchLookup = createCdrLaunchLookupController(
    d.cdrLaunchLookupService ??
      createCdrLaunchLookupService(createTypeormCdrLaunchLookupStore(d.dataSource)),
    workspaceGate,
  )
  const unaided = createUnaidedResultsController(
    d.unaidedResultsService ??
      createUnaidedResultsService(createTypeormUnaidedResultsStore(d.dataSource)),
    workspaceGate,
  )
  // Patient/clinical routes require PHI access (stakeholder cross-org sessions get 403).
  // Invoice/payment/line-item routes stay reachable for financial rollups; patient identity
  // refs are redacted when canAccessPhi is false (see patientSummaryRef).
  r.get('/noah/deleted', phi, noahDeleted.list)
  r.get('/patients/:patientSlug/noah-deleted', phi, noahDeleted.chart)
  r.get('/noah/patients', noahRead, phi, noah.list)
  r.get('/noah/patients/:slug/actions/:captureSlug/tree', noahRead, phi, noah.expand)
  r.get('/noah/patients/:slug/actions/:captureSlug/readable', noahRead, phi, noah.readable)
  r.get('/noah/patients/:slug', noahRead, phi, noah.detail)
  // Arrow Care presenter mode (QVR-213). Same gate as the clinical review it presents from.
  // `/active` is registered before `/:slug` routes so it is not read as a slug.
  r.post('/presenter-sessions', read, phi, presenter.start)
  r.get('/presenter-sessions/active', read, phi, presenter.active)
  r.post('/presenter-sessions/:slug/resume', read, phi, presenter.resume)
  r.post('/presenter-sessions/:slug/heartbeat', read, phi, presenter.heartbeat)
  r.post('/presenter-sessions/:slug/screens', read, phi, presenter.recordScreen)
  r.patch('/presenter-sessions/:slug/visit', read, phi, presenter.changeVisit)
  r.post('/presenter-sessions/:slug/suspend', read, phi, presenter.suspend)
  r.post('/presenter-sessions/:slug/end', read, phi, presenter.end)
  r.get('/patients/:slug/presenter-sessions', read, phi, presenter.listForPatient)
  r.get('/patients', read, phi, c.list)
  r.get('/visits', read, phi, visits.list)
  // Arrow Care visit workspace (QVR-268). Clinical review read + PHI access; never bullseye-only.
  r.get('/patients/:patientSlug/launch-lookup', noahRead, phi, launchLookup.lookup)
  r.get('/patients/:patientSlug/visits/:visitSlug/workspace', noahRead, phi, workspace.get)
  r.patch('/patients/:patientSlug/visits/:visitSlug/workspace', noahRead, phi, workspace.patch)
  // Arrow Care unaided audiogram counseling results (QVR-224). Read-only; clinical review read + PHI access.
  r.get('/patients/:patientSlug/visits/:visitSlug/unaided-results', noahRead, phi, unaided.get)
  // Arrow Care imported Suno patient intake & unmatched queue (QVR-221). Read-only + PHI access.
  const intake = createCdrIntakeController({
    dataSource: d.dataSource,
    isPatientIntakeViewEnabled: d.isPatientIntakeViewEnabled,
  })
  r.get('/patients/:slug/intake', read, phi, intake.getPatientIntake)
  r.get('/patients/:slug/visits/:visitSlug/intake', read, phi, intake.getPatientVisitIntake)
  r.get('/unmatched-intakes', read, phi, intake.listUnmatchedIntakes)
  r.get('/patients/:slug/visits', read, phi, c.listVisits)
  r.get('/patients/:slug/devices', read, phi, c.listDevices)
  r.get('/patients/:slug', read, phi, c.get)
  r.get('/invoices', read, invoices.listInvoices)
  r.get('/invoices/:slug', read, invoices.getInvoice)
  r.get('/line-items', read, invoices.listLineItems)
  r.get('/payments', read, payments.listPayments)
  r.get('/payments/:slug', read, payments.getPayment)
  r.get('/appointment-types', orgAdmin, appointmentTypes.listMappings)
  r.patch('/appointment-types/:slug', orgAdmin, appointmentTypes.patchMapping)
  r.get('/fee-mappings', orgAdmin, feeMappings.listMappings)
  r.put('/fee-mappings', orgAdmin, feeMappings.putMapping)
  r.get('/adjustment-type-mappings', orgAdmin, adjustmentTypeMappings.listMappings)
  r.put('/adjustment-type-mappings', orgAdmin, adjustmentTypeMappings.putMapping)
  r.delete('/adjustment-type-mappings/:slug', orgAdmin, adjustmentTypeMappings.deleteMapping)
  r.get('/ehr-users', orgAdmin, ehrUsers.list)
  r.patch('/ehr-users/:slug', orgAdmin, ehrUsers.patch)
  r.get('/mapping-impact', orgAdmin, (req, res) => {
    const parsed = parseQuery(req.query, mappingImpactQuerySchema)
    if (!parsed.ok) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
      return
    }
    res.json(computeMappingImpact(parsed.value.kind))
  })
  r.get('/ehr-lists', operator, ehrLists.list)
  // Split log and inbox listing are metadata (keys, sizes, status) — no requirePhiAccess.
  r.get('/inbound-drops', operator, inboundDrops.list)
  r.get('/inbound-inbox', operator, inboundDrops.listInbox)
  r.get('/sage-export-allowlist', operator, sageAllowlist.list)
  r.put('/sage-export-allowlist', operator, sageAllowlist.replace)
  r.get('/sage-export-publishes', operator, sageAllowlist.listPublishes)
  r.post('/patients/:slug/sync-clinical-measures', operator, phi, c.syncClinicalMeasures)
  r.get('/clinical-measures-sync-runs/:runSlug', operator, phi, c.getClinicalMeasuresSyncRun)
  return r
}
