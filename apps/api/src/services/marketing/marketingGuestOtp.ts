import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import { GUEST_VERIFICATION_OTP_TTL_MS } from '@quiver/types'
import { MarketingGuestOtpAttempt } from '../../entities/MarketingGuestOtpAttempt'
import { MarketingSupportListDownloadGrant } from '../../entities/MarketingSupportListDownloadGrant'
import { generateNumericOtp, hashVerificationSecret } from '../guest/tokenUtils'
import { workflowEmailService } from '../email/WorkflowEmailService'
import { assertMarketingGrantRetrievable, MarketingHandoffError } from './marketingHandoff'

const MAX_VERIFY_ATTEMPTS = 5

export async function startMarketingEmailOtp(
  dataSource: DataSource,
  grantId: number,
): Promise<{ attemptId: string; code: string }> {
  const grant = await dataSource.getRepository(MarketingSupportListDownloadGrant).findOne({
    where: { id: grantId },
  })
  if (grant == null || grant.recipientEmail == null) throw new MarketingHandoffError('not_found')
  await assertMarketingGrantRetrievable(dataSource, grant)
  const code = generateNumericOtp()
  const attempt = dataSource.getRepository(MarketingGuestOtpAttempt).create({
    id: randomUUID(),
    grantId: grant.id,
    secretHash: hashVerificationSecret(code),
    attemptCount: 0,
    expiresAt: new Date(Date.now() + GUEST_VERIFICATION_OTP_TTL_MS),
  })
  await dataSource.getRepository(MarketingGuestOtpAttempt).save(attempt)
  return { attemptId: attempt.id, code }
}

export async function sendMarketingEmailOtp(
  to: string,
  code: string,
  listName: string,
): Promise<void> {
  await workflowEmailService.sendMarketingListOtp({ to, code, listName })
}

export async function verifyMarketingEmailOtp(
  dataSource: DataSource,
  grantId: number,
  attemptId: string,
  code: string,
): Promise<boolean> {
  const grant = await dataSource.getRepository(MarketingSupportListDownloadGrant).findOne({
    where: { id: grantId },
  })
  if (grant == null) throw new MarketingHandoffError('not_found')
  await assertMarketingGrantRetrievable(dataSource, grant)
  const repo = dataSource.getRepository(MarketingGuestOtpAttempt)
  const attempt = await repo.findOne({ where: { id: attemptId, grantId } })
  if (attempt == null || attempt.expiresAt <= new Date()) return false
  if (attempt.attemptCount >= MAX_VERIFY_ATTEMPTS) return false
  attempt.attemptCount += 1
  await repo.save(attempt)
  const ok = attempt.secretHash === hashVerificationSecret(code)
  if (!ok) return false
  await repo.delete({ id: attemptId })
  if (grant.verifiedAt == null) {
    grant.verifiedAt = new Date()
    await dataSource.getRepository(MarketingSupportListDownloadGrant).save(grant)
  }
  return true
}

export async function loadMarketingGrantForSlug(
  dataSource: DataSource,
  grantSlug: string,
): Promise<{ grant: MarketingSupportListDownloadGrant; listName: string }> {
  const grant = await dataSource.getRepository(MarketingSupportListDownloadGrant).findOne({
    where: { slug: grantSlug },
  })
  if (grant == null) throw new MarketingHandoffError('not_found')
  const list = await assertMarketingGrantRetrievable(dataSource, grant)
  return { grant, listName: list.name }
}
