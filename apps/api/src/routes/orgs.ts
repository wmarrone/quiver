import express, { Router } from 'express'
import { DataSource } from 'typeorm'
import { createOrgController } from '../controllers/orgController'
import { createOrgEhrConnectionController } from '../controllers/orgEhrConnectionController'
import { createAuthDomainController } from '../controllers/authDomainController'
import { createOrgRelationshipController } from '../controllers/orgRelationshipController'
import { createOrgNetworkController } from '../controllers/orgNetworkController'
import { createOrgFeatureAccessController } from '../controllers/orgFeatureAccessController'
import { createAccessVisibilityController } from '../controllers/accessVisibilityController'
import { requireFeature } from '../services/authz/featureGuards'
import { requireOperator } from '../services/authz/operatorAccess'
import { requirePhiAccess } from '../services/authz/withinOrg'
import { createOrgLocationEhrController } from '../controllers/orgLocationEhrController'
import { buildAuthDomainControllerDeps, type MountAuthDomainRoutesDeps } from './authDomains'
import { createNoahEsOperatorController } from '../controllers/noahEsController'
import { createOrgIntakeAssignmentController } from '../controllers/orgIntakeAssignmentController'
import { createProductionNoahEsStack } from '../services/noahEs/noahEsProduction'

/**
 * @param d — `DataSource` only, or full deps. With Cognito, `/:orgSlug/auth-domains` is registered first.
 */
export function createOrgsRouter(
  d: DataSource | MountAuthDomainRoutesDeps,
): ReturnType<typeof Router> {
  const r = Router()
  const dataSource: DataSource = d instanceof DataSource ? d : d.dataSource
  const hasAuthDomains = !(d instanceof DataSource)
  const c = createOrgController(dataSource)
  const relC = createOrgRelationshipController(dataSource)
  const netC = createOrgNetworkController(dataSource)
  const fac = createOrgFeatureAccessController(dataSource)
  const vis = createAccessVisibilityController(dataSource)
  const operator = requireOperator()
  const usersManage = requireFeature(dataSource, 'org-admin.users.manage')
  const locEhrC = createOrgLocationEhrController(dataSource)
  const phi = requirePhiAccess()
  r.get('/:slug/location-ehr-links', operator, locEhrC.listLinks)
  r.post('/:slug/locations/:locationSlug/ehr-links', operator, locEhrC.attach)
  r.patch(
    '/:slug/locations/:locationSlug/ehr-links/:linkSlug/cdr-primary',
    operator,
    locEhrC.setCdrPrimary,
  )
  r.get('/:slug/locations/merges/:runSlug', operator, phi, locEhrC.getMerge)
  r.post('/:slug/locations/:sourceSlug/merge', operator, phi, locEhrC.merge)
  if (hasAuthDomains) {
    const adC = createAuthDomainController(
      buildAuthDomainControllerDeps(d as MountAuthDomainRoutesDeps),
    )
    const ehrC = createOrgEhrConnectionController(d as MountAuthDomainRoutesDeps)
    r.get('/:orgSlug/auth-domains', operator, adC.listByOrg)
    r.post('/:orgSlug/auth-domains', operator, adC.createForOrg)
    r.get('/:slug/ehr-connection', operator, ehrC.get)
    r.put('/:slug/ehr-connection', operator, ehrC.put)
    r.patch('/:slug/ehr-connection/auto-sync', operator, ehrC.patchAutoSync)
    r.patch('/:slug/ehr-connection/full-resync', operator, ehrC.patchPendingFullResync)
    r.patch('/:slug/ehr-connection/pending-file-import', operator, ehrC.patchPendingFileImport)
    r.delete('/:slug/ehr-connection', operator, ehrC.remove)
    r.post('/:slug/ehr-connection/test', operator, ehrC.test)
    r.post('/:slug/ehr-connection/hydrate-metadata', operator, ehrC.hydrateMetadata)
    r.post('/:slug/ehr-connection/sync', operator, ehrC.sync)
    r.post('/:slug/ehr-connection/sync-appointments', operator, ehrC.syncAppointments)
    r.post('/:slug/ehr-connection/sync-clinical-measures', operator, ehrC.syncClinicalMeasures)
    r.post(
      '/:slug/ehr-connection/import-billing-csv',
      operator,
      express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }),
      ehrC.importBillingCsv,
    )
    r.post(
      '/:slug/ehr-connection/import-payments-csv',
      operator,
      express.text({ type: ['text/csv', 'text/plain'], limit: '10mb' }),
      ehrC.importPaymentsCsv,
    )
    r.post(
      '/:slug/ehr-connection/import-noah-kb-xml',
      operator,
      express.text({ type: ['text/xml', 'application/xml', 'text/plain'], limit: '50mb' }),
      ehrC.importNoahKbXml,
    )
    r.get('/:slug/ehr-connection/runs', operator, ehrC.listRuns)
    r.get('/:slug/ehr-connection/inbound-files', operator, ehrC.listInboundFiles)
    const intakeAssignC = createOrgIntakeAssignmentController({
      dataSource,
      encryptedFields: (d as MountAuthDomainRoutesDeps).encryptedFields,
    })
    r.get('/:slug/intake-assignment', operator, intakeAssignC.get)
    r.post('/:slug/intake-assignment/propose', operator, intakeAssignC.propose)
    r.put('/:slug/intake-assignment', operator, intakeAssignC.upsert)
    r.delete('/:slug/intake-assignment', operator, intakeAssignC.remove)
    const noah = createProductionNoahEsStack(d as MountAuthDomainRoutesDeps)
    const noahC = createNoahEsOperatorController(noah.connection, noah.harvest, dataSource)
    r.get('/:slug/noah-es-connection', operator, phi, noahC.get)
    r.get('/:slug/noah-es-connection/activity', operator, phi, noahC.activity)
    r.post('/:slug/noah-es-connection/app-connection', operator, phi, noahC.start)
    r.post('/:slug/noah-es-connection/app-connection-update', operator, phi, noahC.update)
    r.post('/:slug/noah-es-connection/grant-refresh', operator, phi, noahC.refresh)
    r.post('/:slug/noah-es-connection/harvest', operator, phi, noahC.harvest)
  }
  r.get('/network', operator, netC.getWholeNetwork)
  r.get('/:slug/feature-holders', usersManage, vis.getOrgFeatureHolders)
  r.get('/:slug/feature-access/overrides', operator, fac.getOverrides)
  r.put('/:slug/feature-access/overrides', operator, fac.putOverrides)
  r.delete('/:slug/feature-access/overrides', operator, fac.deleteOverrides)
  r.get('/:slug/relationships', operator, relC.listByOrgSlug)
  r.get('/:slug/network', operator, netC.getOrgNetwork)
  r.get('/', operator, c.list)
  r.post('/from-scenario', operator, c.createFromScenario)
  r.post('/', operator, c.create)
  r.get('/:slug', operator, c.get)
  r.patch('/:slug', operator, c.update)
  r.delete('/:slug', operator, c.deactivate)
  return r
}
