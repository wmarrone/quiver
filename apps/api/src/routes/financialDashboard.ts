import { Router, type RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import type { FinancialDashboardView } from '@quiver/types'
import { createFinancialDashboardController } from '../controllers/financialDashboardController'
import { requireFeature } from '../services/authz/featureGuards'
import { requirePhiAccess } from '../services/authz/withinOrg'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'

function bindView(view: FinancialDashboardView): RequestHandler {
  return (req, _res, next) => {
    req.params.view = view
    next()
  }
}

export function createFinancialDashboardRouter(
  dataSource: DataSource,
  platformSettings: PlatformSettingsService,
): ReturnType<typeof Router> {
  const r = Router()
  const c = createFinancialDashboardController(dataSource, platformSettings)
  const practice = requireFeature(dataSource, 'financial.dashboard.practice')
  const portfolio = requireFeature(dataSource, 'financial.dashboard.portfolio')
  const phi = requirePhiAccess()

  r.get('/practice/month-to-date', bindView('practice'), practice, c.getMonthToDate)
  r.get('/practice/forecast', bindView('practice'), practice, c.getForecast)
  r.get('/practice/worklist', bindView('practice'), practice, phi, c.getWorklist)
  r.get('/practice/ledger', bindView('practice'), practice, phi, c.getLedger)
  r.get('/practice/opportunity-visits', bindView('practice'), practice, phi, c.getOpportunityVisits)

  r.get('/portfolio/month-to-date', bindView('portfolio'), portfolio, c.getMonthToDate)
  r.get('/portfolio/forecast', bindView('portfolio'), portfolio, c.getForecast)
  r.get('/portfolio/worklist', bindView('portfolio'), portfolio, phi, c.getWorklist)
  r.get('/portfolio/ledger', bindView('portfolio'), portfolio, phi, c.getLedger)
  r.get('/portfolio/opportunity-visits', bindView('portfolio'), portfolio, phi, c.getOpportunityVisits)

  return r
}
