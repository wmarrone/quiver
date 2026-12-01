import request from 'supertest'
import { expect, it, vi } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { StaffLicense } from '../../../apps/api/src/entities/StaffLicense'
import { StaffProfile } from '../../../apps/api/src/entities/StaffProfile'
import { createStaffLicense } from '../../../apps/api/src/services/staff/staffLicenseService'
import { updateStaffProfile } from '../../../apps/api/src/services/staff/staffProfileService'
import { testPrincipal } from '../../../apps/api/src/__tests__/testPrincipal'
import { describeDb } from '../setup'
import {
  isoDateOffset,
  makeStaffApp,
  makeStaffOrg,
  makeStaffUser,
  PRACTICE_TYPE,
} from './staffTestHelpers'

describeDb(
  'integration: staff audit redaction, rollback, no-echo errors, and NPI validation + duplicate warning (QVR-152-API-05, API-06)',
  () => {
    it('QVR-152-API-05: writes atomic audit rows with zero raw NPI/license numbers in audit details, HTTP 400/409 error bodies, or console output', async () => {
      const logSpies = [
        vi.spyOn(console, 'log'),
        vi.spyOn(console, 'info'),
        vi.spyOn(console, 'warn'),
        vi.spyOn(console, 'error'),
      ]

      try {
        const practice = await makeStaffOrg('AuditStaffPrac', PRACTICE_TYPE)
        const mgr = await makeStaffUser({
          org: practice,
          firstName: 'Audit',
          lastName: 'Manager',
          isAdmin: true,
        })
        const provider = await makeStaffUser({
          org: practice,
          firstName: 'Audit',
          lastName: 'Provider',
          isProvider: true,
        })
        const app = makeStaffApp(mgr, practice)

        const secretNpi = '1234567893'
        const secretLicNum = 'SECRET-TX-998877'
        const badStateSentinel = 'ZZ-BADSTATE'
        const badTypeSentinel = 'BADTYPE_SENTINEL'
        const badStatusSentinel = 'BADSTATUS_SENTINEL'
        const overlongLicSentinel = `OVERLONG_LIC_SENTINEL_${'9'.repeat(80)}`
        const badDateLicSentinel = 'BADDATE_LIC_SENTINEL_123'
        const dupLicSentinel = 'DUP409_LIC_SENTINEL_456'

        // Profile NPI set
        await request(app)
          .patch(`/api/staff/${provider.slug}/profile`)
          .send({ npiNumber: secretNpi })
          .expect(200)

        // Profile NPI clear
        await request(app)
          .patch(`/api/staff/${provider.slug}/profile`)
          .send({ npiNumber: null })
          .expect(200)

        // License create -> update -> 409 duplicate -> deactivate
        const created = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: 'TX',
            licenseType: 'audiologist',
            licenseNumber: secretLicNum,
            expiresOn: isoDateOffset(100),
            status: 'active',
          })
          .expect(201)
        const licenseSlug = created.body.slug as string

        await request(app)
          .patch(`/api/staff/${provider.slug}/licenses/${licenseSlug}`)
          .send({ licenseNumber: `${secretLicNum}-V2`, notes: 'Updated' })
          .expect(200)

        // HTTP 409 duplicate active license body must not echo licenseNumber
        const dup409 = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: 'TX',
            licenseType: 'audiologist',
            licenseNumber: dupLicSentinel,
            status: 'active',
          })
          .expect(409)
        expect(JSON.stringify(dup409.body)).not.toContain(dupLicSentinel)

        // HTTP 400 bodies for bad state, type, status, over-long number, and bad dates must not echo inputs
        const badStateRes = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: badStateSentinel,
            licenseType: 'audiologist',
            licenseNumber: secretLicNum,
            status: 'active',
          })
          .expect(400)
        expect(JSON.stringify(badStateRes.body)).not.toContain(badStateSentinel)
        expect(JSON.stringify(badStateRes.body)).not.toContain(secretLicNum)

        const badTypeRes = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: 'CO',
            licenseType: badTypeSentinel,
            licenseNumber: secretLicNum,
            status: 'active',
          })
          .expect(400)
        expect(JSON.stringify(badTypeRes.body)).not.toContain(badTypeSentinel)
        expect(JSON.stringify(badTypeRes.body)).not.toContain(secretLicNum)

        const badStatusRes = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: 'CO',
            licenseType: 'audiologist',
            licenseNumber: secretLicNum,
            status: badStatusSentinel,
          })
          .expect(400)
        expect(JSON.stringify(badStatusRes.body)).not.toContain(badStatusSentinel)
        expect(JSON.stringify(badStatusRes.body)).not.toContain(secretLicNum)

        const overlongRes = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: 'CO',
            licenseType: 'audiologist',
            licenseNumber: overlongLicSentinel,
            status: 'active',
          })
          .expect(400)
        expect(JSON.stringify(overlongRes.body)).not.toContain(overlongLicSentinel)

        const badDateRes = await request(app)
          .post(`/api/staff/${provider.slug}/licenses`)
          .send({
            state: 'CO',
            licenseType: 'audiologist',
            licenseNumber: badDateLicSentinel,
            issuedOn: '2026-12-31',
            expiresOn: '2025-01-01',
            status: 'active',
          })
          .expect(400)
        expect(JSON.stringify(badDateRes.body)).not.toContain(badDateLicSentinel)

        await request(app).delete(`/api/staff/${provider.slug}/licenses/${licenseSlug}`).expect(204)

        const auditRepo = AppDataSource.getRepository(AuditLog)
        const profileAudits = await auditRepo
          .createQueryBuilder('a')
          .where('a.resourceType = :rt', { rt: 'staff_profile' })
          .andWhere('a.actorUserId = :uid', { uid: mgr.id })
          .orderBy('a.id', 'ASC')
          .getMany()
        expect(profileAudits).toHaveLength(2)
        expect(profileAudits[0]!.action).toBe('STAFF_PROFILE_UPDATED')
        expect(profileAudits[0]!.details).toMatchObject({
          userSlug: provider.slug,
          changed: ['npi'],
        })
        expect(profileAudits[1]!.details).toMatchObject({
          userSlug: provider.slug,
          changed: ['npi'],
        })
        for (const row of profileAudits) {
          expect(JSON.stringify(row.details)).not.toContain(secretNpi)
        }

        const licAudits = await auditRepo
          .createQueryBuilder('a')
          .where('a.resourceType = :rt', { rt: 'staff_license' })
          .andWhere('a.actorUserId = :uid', { uid: mgr.id })
          .orderBy('a.id', 'ASC')
          .getMany()
        expect(licAudits.map((r) => r.action)).toEqual([
          'STAFF_LICENSE_CREATED',
          'STAFF_LICENSE_UPDATED',
          'STAFF_LICENSE_DEACTIVATED',
        ])
        for (const row of licAudits) {
          const serialized = JSON.stringify(row.details)
          expect(serialized).not.toContain(secretLicNum)
          expect(serialized).not.toContain(secretNpi)
        }

        // Verify no console output carried any raw NPI or license sentinel
        const allConsoleOutput = logSpies
          .flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(' ')))
          .join('\n')
        for (const secret of [
          secretNpi,
          secretLicNum,
          overlongLicSentinel,
          badDateLicSentinel,
          dupLicSentinel,
        ]) {
          expect(allConsoleOutput).not.toContain(secret)
        }
      } finally {
        for (const spy of logSpies) spy.mockRestore()
      }
    })

    it('QVR-152-API-05 (rollback): rolls back both license create and NPI update when the transactional audit_log insert fails', async () => {
      const practice = await makeStaffOrg('AuditRollbackPrac', PRACTICE_TYPE)
      const mgr = await makeStaffUser({
        org: practice,
        firstName: 'Rollback',
        lastName: 'Manager',
        isAdmin: true,
      })
      const provider = await makeStaffUser({
        org: practice,
        firstName: 'Rollback',
        lastName: 'Provider',
        isProvider: true,
      })
      const principal = testPrincipal({
        userId: mgr.id,
        orgId: practice.id,
        orgSlug: practice.slug,
        orgType: practice.type,
        orgIsPracticeGroup: practice.isPracticeGroup,
        isAdmin: true,
        roleKeys: ['practice_manager'],
        nonclinicalScope: { kind: 'unrestricted' },
      })

      // Force a real MySQL NOT NULL violation on `audit_log.action` inside the same transaction
      // AFTER `staff_license` / `staff_profile` has been saved.
      const failingAuditRowBuilder = () => ({
        actorUserId: mgr.id,
        orgId: practice.id,
        action: null as unknown as string,
        resourceType: 'staff_license',
        resourceId: 1,
        details: null,
      })

      await expect(
        createStaffLicense(
          AppDataSource,
          principal,
          provider.slug,
          {
            state: 'TX',
            licenseType: 'audiologist',
            licenseNumber: 'TX-ROLLBACK-001',
            status: 'active',
          },
          failingAuditRowBuilder,
        ),
      ).rejects.toThrow()

      expect(
        await AppDataSource.getRepository(StaffLicense).count({
          where: { userId: provider.id },
        }),
      ).toBe(0)

      await expect(
        updateStaffProfile(
          AppDataSource,
          principal,
          provider.slug,
          { npiNumber: '1234567893' },
          failingAuditRowBuilder,
        ),
      ).rejects.toThrow()

      expect(
        await AppDataSource.getRepository(StaffProfile).count({
          where: { userId: provider.id },
        }),
      ).toBe(0)
    })

    it('QVR-152-API-06: validates NPI with CMS Luhn, rejects empty/invalid strings with fixed message, and scopes duplicateNpiWarning to caller visible orgs', async () => {
      const practiceA = await makeStaffOrg('NpiPracA', PRACTICE_TYPE)
      const practiceB = await makeStaffOrg('NpiPracB', PRACTICE_TYPE)

      const mgrA = await makeStaffUser({
        org: practiceA,
        firstName: 'Mgr',
        lastName: 'A',
        isAdmin: true,
      })
      const mgrB = await makeStaffUser({
        org: practiceB,
        firstName: 'Mgr',
        lastName: 'B',
        isAdmin: true,
      })
      const provA1 = await makeStaffUser({
        org: practiceA,
        firstName: 'Prov',
        lastName: 'A1',
        isProvider: true,
      })
      const provA2 = await makeStaffUser({
        org: practiceA,
        firstName: 'Prov',
        lastName: 'A2',
        isProvider: true,
      })
      const provB1 = await makeStaffUser({
        org: practiceB,
        firstName: 'Prov',
        lastName: 'B1',
        isProvider: true,
      })

      const appA = makeStaffApp(mgrA, practiceA)
      const appB = makeStaffApp(mgrB, practiceB)

      // Invalid Luhn rejected with fixed message (no echoed NPI!)
      const badLuhn = await request(appA)
        .patch(`/api/staff/${provA1.slug}/profile`)
        .send({ npiNumber: '1234567890' })
        .expect(400)
      expect(badLuhn.body.detail).toBe('NPI is not valid')
      expect(JSON.stringify(badLuhn.body)).not.toContain('1234567890')

      // Empty / whitespace string rejected (only null clears)
      const emptyStr = await request(appA)
        .patch(`/api/staff/${provA1.slug}/profile`)
        .send({ npiNumber: '' })
        .expect(400)
      expect(emptyStr.body.detail).toBe('NPI is not valid')

      const spacesStr = await request(appA)
        .patch(`/api/staff/${provA1.slug}/profile`)
        .send({ npiNumber: '   ' })
        .expect(400)
      expect(spacesStr.body.detail).toBe('NPI is not valid')

      // Practice B sets valid NPI first
      const saveB1 = await request(appB)
        .patch(`/api/staff/${provB1.slug}/profile`)
        .send({ npiNumber: '2000000002' })
        .expect(200)
      expect(saveB1.body).toMatchObject({
        userSlug: provB1.slug,
        npiNumber: '2000000002',
        duplicateNpiWarning: false,
      })

      // Practice A sets the SAME NPI on provA1 -> NO cross-tenant leak (duplicateNpiWarning: false!)
      const saveA1 = await request(appA)
        .patch(`/api/staff/${provA1.slug}/profile`)
        .send({ npiNumber: '2000000002' })
        .expect(200)
      expect(saveA1.body).toMatchObject({
        userSlug: provA1.slug,
        npiNumber: '2000000002',
        duplicateNpiWarning: false,
      })

      // Practice A sets the SAME NPI on provA2 -> both save, warning is true within caller's visible scope
      const saveA2 = await request(appA)
        .patch(`/api/staff/${provA2.slug}/profile`)
        .send({ npiNumber: '2000000002' })
        .expect(200)
      expect(saveA2.body).toMatchObject({
        userSlug: provA2.slug,
        npiNumber: '2000000002',
        duplicateNpiWarning: true,
      })

      // Clearing provA2's NPI to null succeeds and sets duplicateNpiWarning: false
      const cleared = await request(appA)
        .patch(`/api/staff/${provA2.slug}/profile`)
        .send({ npiNumber: null })
        .expect(200)
      expect(cleared.body).toMatchObject({
        userSlug: provA2.slug,
        npiNumber: null,
        duplicateNpiWarning: false,
      })
    })
  },
)
