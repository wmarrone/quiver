import request from 'supertest'
import { expect, it } from 'vitest'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { describeDb } from '../setup'
import {
  isoDateOffset,
  makeStaffApp,
  makeStaffOrg,
  makeStaffUser,
  PRACTICE_TYPE,
} from './staffTestHelpers'

describeDb(
  'integration: staff audit redaction and NPI validation + duplicate warning (QVR-152-API-05, API-06)',
  () => {
    it('QVR-152-API-05: writes atomic audit rows for license and profile mutations with zero raw NPI or license numbers in audit details', async () => {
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

      // License create -> update -> deactivate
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
