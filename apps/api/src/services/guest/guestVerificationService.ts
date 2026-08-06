import { createHash, randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { WorkflowVerificationPolicy } from '@quiver/types'
import { GUEST_VERIFICATION_OTP_TTL_MS } from '@quiver/types'
import { GuestVerificationAttempt } from '../../entities/GuestVerificationAttempt'
import type { WorkflowAssignment } from '../../entities/WorkflowAssignment'
import { generateNumericOtp, hashVerificationSecret } from './tokenUtils'
import { verifyKnowledgeFactor, type KnowledgeFactorInput } from './knowledgeFactorService'

const MAX_VERIFY_ATTEMPTS = 5
/** Documented lockout: 5 failed knowledge attempts per grant per hour. */
const MAX_KNOWLEDGE_FAILURES_PER_HOUR = 5
const KNOWLEDGE_LOCKOUT_WINDOW_MS = 60 * 60 * 1000
/** Placeholder secret_hash for knowledge lockout rows (not a real secret). */
const KNOWLEDGE_LOCKOUT_SECRET_HASH = createHash('sha256')
  .update('knowledge-lockout-counter', 'utf8')
  .digest('hex')

export async function cleanupExpiredVerificationAttempts(dataSource: DataSource): Promise<void> {
  await dataSource.query(
    `DELETE FROM \`guest_verification_attempt\` WHERE \`expires_at\` < UTC_TIMESTAMP(3)`,
  )
}

export async function startEmailOtpAttempt(
  dataSource: DataSource,
  grantId: number,
  assignmentId: number,
): Promise<{ attemptId: string; code: string }> {
  await cleanupExpiredVerificationAttempts(dataSource)
  const code = generateNumericOtp()
  const attempt = dataSource.getRepository(GuestVerificationAttempt).create({
    id: randomUUID(),
    grantId,
    workflowAssignmentId: assignmentId,
    mode: 'email_otp',
    secretHash: hashVerificationSecret(code),
    attemptCount: 0,
    expiresAt: new Date(Date.now() + GUEST_VERIFICATION_OTP_TTL_MS),
  })
  await dataSource.getRepository(GuestVerificationAttempt).save(attempt)
  return { attemptId: attempt.id, code }
}

export async function verifyEmailOtp(
  dataSource: DataSource,
  attemptId: string,
  grantId: number,
  code: string,
): Promise<boolean> {
  const repo = dataSource.getRepository(GuestVerificationAttempt)
  const attempt = await repo.findOne({ where: { id: attemptId, grantId, mode: 'email_otp' } })
  if (attempt == null || attempt.expiresAt <= new Date()) return false
  if (attempt.attemptCount >= MAX_VERIFY_ATTEMPTS) return false
  attempt.attemptCount += 1
  await repo.save(attempt)
  const ok = attempt.secretHash === hashVerificationSecret(code)
  if (ok) {
    await repo.delete({ id: attemptId })
  }
  return ok
}

export async function isKnowledgeLockedOut(
  dataSource: DataSource,
  grantId: number,
): Promise<boolean> {
  await cleanupExpiredVerificationAttempts(dataSource)
  const attempt = await dataSource.getRepository(GuestVerificationAttempt).findOne({
    where: { grantId, mode: 'knowledge' },
  })
  if (attempt == null || attempt.expiresAt <= new Date()) return false
  return attempt.attemptCount >= MAX_KNOWLEDGE_FAILURES_PER_HOUR
}

/**
 * Upsert a knowledge-mode attempt row and increment its failure count.
 * Window is one hour from first failure in the current window.
 */
export async function recordKnowledgeFailure(
  dataSource: DataSource,
  grantId: number,
  assignmentId: number,
): Promise<void> {
  await cleanupExpiredVerificationAttempts(dataSource)
  const repo = dataSource.getRepository(GuestVerificationAttempt)
  let attempt = await repo.findOne({ where: { grantId, mode: 'knowledge' } })
  const now = new Date()
  if (attempt == null || attempt.expiresAt <= now) {
    if (attempt != null) {
      await repo.delete({ id: attempt.id })
    }
    attempt = repo.create({
      id: randomUUID(),
      grantId,
      workflowAssignmentId: assignmentId,
      mode: 'knowledge',
      secretHash: KNOWLEDGE_LOCKOUT_SECRET_HASH,
      attemptCount: 1,
      expiresAt: new Date(now.getTime() + KNOWLEDGE_LOCKOUT_WINDOW_MS),
    })
    await repo.save(attempt)
    return
  }
  attempt.attemptCount += 1
  await repo.save(attempt)
}

export async function clearKnowledgeFailures(
  dataSource: DataSource,
  grantId: number,
): Promise<void> {
  await dataSource.getRepository(GuestVerificationAttempt).delete({ grantId, mode: 'knowledge' })
}

export async function verifyKnowledgeForGrant(
  dataSource: DataSource,
  assignment: WorkflowAssignment,
  input: KnowledgeFactorInput,
): Promise<boolean> {
  if (assignment.subjectPatientId == null) return false
  return verifyKnowledgeFactor(
    dataSource,
    assignment.subjectPatientId,
    assignment.ownerOrgId,
    input,
  )
}

export function verificationPolicyNeedsEmailOtp(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'email_otp' || policy === 'knowledge_and_otp'
}

export function verificationPolicyNeedsKnowledge(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'knowledge' || policy === 'knowledge_and_otp'
}

export function isFullyVerifiedForPolicy(
  policy: WorkflowVerificationPolicy,
  flags: { emailOtpPassed: boolean; knowledgePassed: boolean },
): boolean {
  if (policy === 'none') return true
  if (policy === 'email_otp') return flags.emailOtpPassed
  if (policy === 'knowledge') return flags.knowledgePassed
  return flags.emailOtpPassed && flags.knowledgePassed
}
