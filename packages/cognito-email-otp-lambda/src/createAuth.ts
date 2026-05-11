import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses'
import type { CreateAuthChallengeTriggerHandler } from 'aws-lambda'
import { randomInt } from 'node:crypto'
import { buildLoginOtpEmailHtml } from '@quiver/email-branding'

const ses = new SESClient({})

function generateSixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0')
}

function readNumberEnv(name: string, fallback: number): number {
  const v = process.env[name]
  if (v == null || v.length === 0) return fallback
  const n = parseInt(v, 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/**
 * Cognito CreateAuthChallenge — email OTP via SES.
 */
export const handler: CreateAuthChallengeTriggerHandler = async (event) => {
  const email = (event.request.userAttributes?.email as string | undefined)?.trim() ?? ''
  const from = process.env.OTP_SES_FROM_ADDRESS?.trim() ?? ''
  if (from.length === 0 || email.length === 0) {
    throw new Error('OTP_SES_FROM_ADDRESS and user email are required')
  }

  const minutesValid = readNumberEnv('OTP_CODE_TTL_MINUTES', 10)
  const code = generateSixDigitCode()

  event.response.privateChallengeParameters = { answer: code }
  event.response.challengeMetadata = { ttlMinutes: String(minutesValid) }

  const meta = event.request.clientMetadata ?? {}
  const html = buildLoginOtpEmailHtml({
    code,
    minutesValid,
    productName: typeof meta.productName === 'string' ? meta.productName : undefined,
    primaryHex: typeof meta.primaryHex === 'string' ? meta.primaryHex : undefined,
    backgroundHex: typeof meta.backgroundHex === 'string' ? meta.backgroundHex : undefined,
    foregroundHex: typeof meta.foregroundHex === 'string' ? meta.foregroundHex : undefined,
    mutedHex: typeof meta.mutedHex === 'string' ? meta.mutedHex : undefined,
  })

  await ses.send(
    new SendEmailCommand({
      Source: from,
      Destination: { ToAddresses: [email] },
      Message: {
        Subject: {
          Charset: 'UTF-8',
          Data: `${typeof meta.productName === 'string' ? meta.productName : 'Quiver'} sign-in code`,
        },
        Body: {
          Html: { Charset: 'UTF-8', Data: html },
          Text: {
            Charset: 'UTF-8',
            Data: `Your sign-in code is ${code}. It expires in ${minutesValid} minutes. If you did not request this, ignore this email.`,
          },
        },
      },
    }),
  )

  return event
}
