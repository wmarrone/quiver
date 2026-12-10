import request from 'supertest'
import { expect, it } from 'vitest'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  generateSlug,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { OrgFeatureGrant } from '../../../apps/api/src/entities/OrgFeatureGrant'
import { WorkflowAssignment } from '../../../apps/api/src/entities/WorkflowAssignment'
import { WorkflowAssignmentItem } from '../../../apps/api/src/entities/WorkflowAssignmentItem'
import { WorkflowDefinition } from '../../../apps/api/src/entities/WorkflowDefinition'
import { createQuestionnaireDraft } from '../../../apps/api/src/services/questionnaires/questionnaireCatalogService'
import {
  NonAssignableDefinitionError,
  assertAssignmentDefinitionsAssignable,
  resolveIsAssignableForNewDraft,
} from '../../../apps/api/src/services/workflows/assignableDefinitionGuard'
import { buildWorkflowsNonAssignableTestApp } from '../../../apps/api/src/__tests__/support/workflowsNonAssignableTestApp'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'

const PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const SYNTHETIC_SCHEMA = {
  schemaVersion: 1 as const,
  sections: [{ id: 'sec_1', title: 'Section 1', order: 1 }],
  questions: [
    {
      id: 'q_1',
      sectionId: 'sec_1',
      order: 1,
      type: 'free_text' as const,
      prompt: 'Synthetic prompt',
      required: false,
    },
  ],
}

describeDb(
  'QVR-45 MySQL integration: migration 150 is_assignable default & non-assignable guard routes',
  () => {
    it('defaults workflow_definition.is_assignable to 1 in MySQL, inherits false on v2 drafts, runs real JOIN guard, and blocks staff/operator routes', async () => {
      const suffix = generateSlug().slice(0, 8)
      const defaultSlug = `assign-def-${suffix}`
      const nonAssignSlug = `render-only-${suffix}`

      // 1) Migration 150 column default: raw INSERT omitting is_assignable defaults to 1 (true)
      await AppDataSource.query(
        `INSERT INTO workflow_definition (slug, version, title, \`schema\`, is_phi, status)
       VALUES (?, 1, 'Synthetic Assignable Form', ?, 0, 'published')`,
        [defaultSlug, JSON.stringify(SYNTHETIC_SCHEMA)],
      )
      const rawCol = (await AppDataSource.query(
        `SELECT is_assignable AS isAssignable FROM workflow_definition WHERE slug = ? AND version = 1`,
        [defaultSlug],
      )) as Array<{ isAssignable: number }>
      expect(Number(rawCol[0]?.isAssignable)).toBe(1)

      const defRepo = AppDataSource.getRepository(WorkflowDefinition)
      const assignableDef = await defRepo.findOneByOrFail({ slug: defaultSlug, version: 1 })
      expect(assignableDef.isAssignable).toBe(true)

      // Seed a published non-assignable definition (is_assignable = 0)
      const nonAssignableDef = await defRepo.save(
        defRepo.create({
          slug: nonAssignSlug,
          version: 1,
          title: 'Synthetic Render-Only Form',
          schema: SYNTHETIC_SCHEMA,
          isPhi: true,
          isAssignable: false,
          status: 'published',
          ownerOrgId: null,
          deactivatedAt: null,
        }),
      )
      expect(nonAssignableDef.isAssignable).toBe(false)

      // 2) resolveIsAssignableForNewDraft & createQuestionnaireDraft against real MySQL (BH45P-1)
      await expect(
        resolveIsAssignableForNewDraft(AppDataSource, ARROW_PATIENT_INTAKE_SLUG),
      ).resolves.toBe(false)
      await expect(resolveIsAssignableForNewDraft(AppDataSource, nonAssignSlug)).resolves.toBe(
        false,
      )
      await expect(resolveIsAssignableForNewDraft(AppDataSource, defaultSlug)).resolves.toBe(true)

      const v2Draft = await createQuestionnaireDraft(AppDataSource, {
        slug: nonAssignSlug,
        title: 'Synthetic Render-Only Form v2',
        schema: SYNTHETIC_SCHEMA,
        isPhi: true,
      })
      expect(v2Draft.version).toBe(2)
      expect(v2Draft.isAssignable).toBe(false)

      // 3) Real JOIN query in assertAssignmentDefinitionsAssignable against MySQL
      const practice = await seedOrg(AppDataSource, {
        name: `Synthetic Workflow Practice ${suffix}`,
        type: PRACTICE_TYPE,
        isHipaaCe: true,
      })
      const platformOrg = await seedOrg(AppDataSource, {
        name: `Synthetic Platform Org ${suffix}`,
        type: PLATFORM_ORG_TYPE_CODE,
      })
      const staffUser = await seedUser(AppDataSource, {
        orgId: practice.id,
        email: `wf-staff-${suffix}@example.test`,
        isAdmin: true,
      })
      const operatorUser = await seedUser(AppDataSource, {
        orgId: platformOrg.id,
        email: `wf-op-${suffix}@example.test`,
        isAdmin: true,
      })

      // Ensure guest-workflow-access is granted to practice_manager (upsert avoids duplicate key after seedOrg)
      const grantRepo = AppDataSource.getRepository(OrgFeatureGrant)
      await grantRepo.upsert(
        {
          orgId: practice.id,
          roleKey: 'practice_manager',
          featureKey: 'guest-workflow-access',
          enabled: true,
        },
        ['orgId', 'roleKey', 'featureKey'],
      )

      const assignRepo = AppDataSource.getRepository(WorkflowAssignment)
      const itemRepo = AppDataSource.getRepository(WorkflowAssignmentItem)
      const expiresAt = new Date(Date.now() + 86_400_000)

      const okAssignment = await assignRepo.save(
        assignRepo.create({
          ownerOrgId: practice.id,
          createdByUserId: staffUser.id,
          createdInOrgId: practice.id,
          recipientName: 'Synthetic Recipient Ok',
          recipientEmail: 'recipient-ok@example.test',
          deliveryMethod: 'email',
          deliveryApp: 'apex',
          verificationPolicy: 'none',
          status: 'draft',
          expiresAt,
        }),
      )
      await itemRepo.save(
        itemRepo.create({
          workflowAssignmentId: okAssignment.id,
          workflowDefinitionId: assignableDef.id,
          definitionVersion: assignableDef.version,
          sequence: 0,
          isRequired: true,
          status: 'pending',
        }),
      )
      await expect(
        assertAssignmentDefinitionsAssignable(AppDataSource, okAssignment.id),
      ).resolves.toBeUndefined()

      const blockedAssignment = await assignRepo.save(
        assignRepo.create({
          ownerOrgId: practice.id,
          createdByUserId: staffUser.id,
          createdInOrgId: practice.id,
          recipientName: 'Synthetic Recipient Blocked',
          recipientEmail: 'recipient-blocked@example.test',
          deliveryMethod: 'email',
          deliveryApp: 'apex',
          verificationPolicy: 'none',
          status: 'draft',
          expiresAt,
        }),
      )
      await itemRepo.save(
        itemRepo.create({
          workflowAssignmentId: blockedAssignment.id,
          workflowDefinitionId: nonAssignableDef.id,
          definitionVersion: nonAssignableDef.version,
          sequence: 0,
          isRequired: true,
          status: 'pending',
        }),
      )
      await expect(
        assertAssignmentDefinitionsAssignable(AppDataSource, blockedAssignment.id),
      ).rejects.toThrow(NonAssignableDefinitionError)

      // 4) Real HTTP routes: staff workflow routes & operator test-assignment route
      let currentPrincipal = testPrincipal({
        userId: staffUser.id,
        homeUserId: staffUser.id,
        orgId: practice.id,
        effectiveOrgId: practice.id,
        orgType: PRACTICE_TYPE,
        homeOrgType: PRACTICE_TYPE,
        isAdmin: true,
        roleKeys: ['practice_manager'],
        canAccessPhi: true,
      })

      const app = buildWorkflowsNonAssignableTestApp({
        dataSource: AppDataSource,
        getPrincipal: () => currentPrincipal,
      })

      // GET /api/workflows/definitions omits non-assignable definition, includes assignable
      const defsRes = await request(app).get('/api/workflows/definitions')
      expect(defsRes.status).toBe(200)
      const listedSlugs = (defsRes.body.definitions as Array<{ slug: string }>).map((d) => d.slug)
      expect(listedSlugs).toContain(defaultSlug)
      expect(listedSlugs).not.toContain(nonAssignSlug)

      // POST /api/workflows/assignments rejects non-assignable definition with 409
      const createBlocked = await request(app)
        .post('/api/workflows/assignments')
        .send({
          recipientName: 'Synthetic Patient',
          recipientEmail: 'syn@example.test',
          items: [{ definitionSlug: nonAssignSlug, definitionVersion: 1 }],
        })
      expect(createBlocked.status).toBe(409)

      // POST /api/workflows/assignments/:slug/grants & /kiosk reject blocked assignment via real JOIN guard (409)
      const grantBlocked = await request(app)
        .post(`/api/workflows/assignments/${blockedAssignment.slug}/grants`)
        .send({})
      expect(grantBlocked.status).toBe(409)

      const kioskBlocked = await request(app)
        .post(`/api/workflows/assignments/${blockedAssignment.slug}/kiosk`)
        .send({})
      expect(kioskBlocked.status).toBe(409)

      // Operator POST /api/questionnaires/test-assignment rejects non-assignable definition with 409
      currentPrincipal = testPrincipal({
        userId: operatorUser.id,
        homeUserId: operatorUser.id,
        orgId: platformOrg.id,
        effectiveOrgId: platformOrg.id,
        orgType: PLATFORM_ORG_TYPE_CODE,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
        isAdmin: true,
        homeIsAdmin: true,
        canAccessPhi: true,
      })
      const testAssignBlocked = await request(app)
        .post('/api/questionnaires/test-assignment')
        .send({ definitionSlug: nonAssignSlug, definitionVersion: 1 })
      expect(testAssignBlocked.status).toBe(409)
    })
  },
)
