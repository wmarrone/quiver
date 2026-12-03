import express from 'express'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY, type RoleKey } from '@quiver/types'
import type { Org } from '../../entities/Org'
import type { User } from '../../entities/User'
import { createAuditContextMiddleware } from '../../middleware/auditContext'
import { createOrgContextMiddleware } from '../../middleware/orgContext'
import { createDocumentsRouter } from '../../routes/documents'
import { createStaffRouter } from '../../routes/staff'
import type { NonclinicalScope } from '../../services/authz/resolveNonclinicalScope'
import type { DocumentStorageService } from '../../services/documents/DocumentStorageService'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'

type AuthMethod = NonNullable<Principal['authn']>['method']

const PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

export function buildStaffTestApp(
  dataSource: DataSource,
  user: User,
  org: Org,
  storage: DocumentStorageService,
  opts?: {
    roleKeys?: RoleKey[]
    nonclinicalScope?: NonclinicalScope
    authnMethod?: AuthMethod
    isAdmin?: boolean
  },
): express.Express {
  const app = express()
  app.use(express.json())
  app.use(createAuditContextMiddleware(dataSource))
  const isAdmin = opts?.isAdmin ?? user.isAdmin
  const defaultRoles: RoleKey[] =
    opts?.roleKeys ??
    (org.type === PRACTICE_TYPE
      ? isAdmin
        ? ['practice_manager']
        : ['practice_provider']
      : isAdmin
        ? ['org_admin']
        : ['org_user'])
  app.use((req, _res, next) => {
    ;(req as express.Request & { principal?: unknown }).principal = testPrincipal({
      userId: user.id,
      orgId: org.id,
      orgSlug: org.slug,
      orgType: org.type,
      orgIsPracticeGroup: org.isPracticeGroup,
      isAdmin,
      roleKeys: defaultRoles,
      nonclinicalScope: opts?.nonclinicalScope ?? { kind: 'unrestricted' },
      authn:
        opts?.authnMethod === 'assistant_bearer'
          ? {
              method: 'assistant_bearer',
              grantId: 1,
              grantSlug: 'test-grant',
              oauthClientId: 'test-client',
              via: 'mcp',
              writeAllowed: true,
            }
          : { method: 'session' },
    })
    next()
  })
  app.use(createOrgContextMiddleware(dataSource))
  app.use('/api/staff', createStaffRouter(dataSource))
  app.use('/api/documents', createDocumentsRouter(dataSource, storage))
  return app
}
