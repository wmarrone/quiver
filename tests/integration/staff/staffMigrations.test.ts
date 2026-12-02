import { expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { describeDb } from '../setup'

describeDb(
  'integration: staff licensure migrations and feature_default seeding (QVR-152-API-08)',
  () => {
    it('QVR-152-API-08: staff_profile and staff_license schema + operational.staff.manage defaults and summary audit row', async () => {
      // 1. Verify staff_profile and staff_license tables exist with expected generated column & unique index
      const cols = (await AppDataSource.query(
        `SELECT COLUMN_NAME, GENERATION_EXPRESSION
         FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'staff_license'
          AND COLUMN_NAME = 'active_slot'`,
      )) as Array<{ COLUMN_NAME: string; GENERATION_EXPRESSION: string | null }>
      expect(cols).toHaveLength(1)
      expect(cols[0]!.GENERATION_EXPRESSION).toBeTruthy()

      const idx = (await AppDataSource.query(
        `SELECT INDEX_NAME, NON_UNIQUE
         FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'staff_license'
          AND INDEX_NAME = 'UQ_staff_license_active_person_state_type'`,
      )) as Array<{ INDEX_NAME: string; NON_UNIQUE: number }>
      expect(idx.length).toBeGreaterThanOrEqual(4)
      expect(Number(idx[0]!.NON_UNIQUE)).toBe(0)

      // 2. Verify feature_default rows for operational.staff.manage
      const defaults = (await AppDataSource.query(
        `SELECT org_type, role_key, enabled
         FROM feature_default
        WHERE feature_key = 'operational.staff.manage'`,
      )) as Array<{
        org_type: number
        role_key: string
        enabled: number
      }>
      expect(defaults.length).toBeGreaterThan(0)

      const practiceCode = ORG_TYPE_BY_KEY.get('aud_practice')!.code
      const entCode = ORG_TYPE_BY_KEY.get('ent_practice')!.code
      const networkCode = ORG_TYPE_BY_KEY.get('network')!.code
      const supportCode = ORG_TYPE_BY_KEY.get('support_service')!.code
      const investorCode = ORG_TYPE_BY_KEY.get('investor')!.code

      const isDefaultEnabled = (orgType: number, roleKey: string) =>
        defaults.some(
          (r) =>
            Number(r.org_type) === orgType && r.role_key === roleKey && Number(r.enabled) === 1,
        )

      // Enabled ONLY for practice_manager (aud_practice, ent_practice, practice-group network) and org_admin (network)
      expect(isDefaultEnabled(practiceCode, 'practice_manager')).toBe(true)
      expect(isDefaultEnabled(entCode, 'practice_manager')).toBe(true)
      expect(isDefaultEnabled(networkCode, 'practice_manager')).toBe(true)
      expect(isDefaultEnabled(networkCode, 'org_admin')).toBe(true)

      // Disabled (not enabled) by default for org_user, Support Service, Investor, practice_provider, practice_pcc
      expect(isDefaultEnabled(networkCode, 'org_user')).toBe(false)
      expect(isDefaultEnabled(supportCode, 'org_admin')).toBe(false)
      expect(isDefaultEnabled(supportCode, 'org_user')).toBe(false)
      expect(isDefaultEnabled(investorCode, 'org_admin')).toBe(false)
      expect(isDefaultEnabled(investorCode, 'org_user')).toBe(false)
      expect(isDefaultEnabled(practiceCode, 'practice_provider')).toBe(false)
      expect(isDefaultEnabled(practiceCode, 'practice_pcc')).toBe(false)

      // 3. Verify idempotent re-run of migration 1745645100148 when a platform org exists emits
      // STAFF_MANAGE_FEATURE_BACKFILL summary audit row and creates zero user_feature_assignment rows
      const { OperationalStaffManageFeature1745645100148 } =
        await import('../../../apps/api/src/migrations/1745645100148-OperationalStaffManageFeature')
      const beforeAssignments = (await AppDataSource.query(
        `SELECT COUNT(*) AS cnt FROM user_feature_assignment WHERE feature_key = 'operational.staff.manage'`,
      )) as Array<{ cnt: number | string }>

      const qr = AppDataSource.createQueryRunner()
      await qr.connect()
      try {
        const existingPlatform = (await qr.query(
          `SELECT id FROM org WHERE type = 0 LIMIT 1`,
        )) as Array<{ id: number }>
        if (existingPlatform.length === 0) {
          await qr.query(
            `INSERT INTO org (slug, name, type, is_hipaa_ce, is_practice_group)
           VALUES ('platmigtest001', 'Platform Mig Test', 0, 0, 0)`,
          )
        }
        await new OperationalStaffManageFeature1745645100148().up(qr)
      } finally {
        await qr.release()
      }

      const afterAssignments = (await AppDataSource.query(
        `SELECT COUNT(*) AS cnt FROM user_feature_assignment WHERE feature_key = 'operational.staff.manage'`,
      )) as Array<{ cnt: number | string }>
      expect(Number(afterAssignments[0]!.cnt)).toBe(Number(beforeAssignments[0]!.cnt))

      const audits = (await AppDataSource.query(
        `SELECT action, details
         FROM audit_log
        WHERE action = 'STAFF_MANAGE_FEATURE_BACKFILL'
          AND JSON_EXTRACT(details, '$.featureKey') = 'operational.staff.manage'`,
      )) as Array<{ action: string; details: unknown }>
      expect(audits.length).toBeGreaterThanOrEqual(1)
    })
  },
)
