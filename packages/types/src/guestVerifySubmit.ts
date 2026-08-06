import type { WorkflowVerificationPolicy } from './workflows.js'

function needsEmailOtp(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'email_otp' || policy === 'knowledge_and_otp'
}

function needsKnowledge(policy: WorkflowVerificationPolicy): boolean {
  return policy === 'knowledge' || policy === 'knowledge_and_otp'
}

/** Whether Care/Apex verify forms have enough fields to call `POST /guest/verify`. */
export function canSubmitGuestVerify(opts: {
  policy: WorkflowVerificationPolicy
  otpAttemptId: string | null
  otpCode: string
  dob: string
  phoneLastFour: string
}): boolean {
  const showOtp = needsEmailOtp(opts.policy)
  const showKnowledge = needsKnowledge(opts.policy)
  if (showOtp) {
    if (opts.otpAttemptId == null || opts.otpAttemptId.length === 0) return false
    if (opts.otpCode.trim().length === 0) return false
  }
  if (showKnowledge) {
    if (opts.dob.trim().length === 0) return false
    if (!/^\d{4}$/.test(opts.phoneLastFour.trim())) return false
  }
  return showOtp || showKnowledge
}
