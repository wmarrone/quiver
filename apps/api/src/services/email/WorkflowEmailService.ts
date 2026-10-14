import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses'
import {
  marketingListInviteFirstLine,
  marketingListInviteSubject,
  marketingListOtpNamingLine,
  marketingListOtpSubject,
} from '@quiver/types'
import { getAwsRegion, getSesFromAddress, getSesIdentityArn } from '../../config/env'

export type MagicLinkEmailParams = {
  to: string
  recipientName: string
  orgDisplayName: string
  linkUrl: string
  isReminder?: boolean
  isReissue?: boolean
}

let sesClient: SESClient | null = null

function getSesClient(): SESClient {
  if (sesClient == null) {
    sesClient = new SESClient({ region: getAwsRegion() })
  }
  return sesClient
}

export class WorkflowEmailService {
  async sendVerificationOtp(params: {
    to: string
    recipientName: string
    code: string
  }): Promise<void> {
    const from = getSesFromAddress()
    const subject = 'Your verification code'
    const bodyText = [
      `Hello ${params.recipientName},`,
      '',
      `Your verification code is: ${params.code}`,
      '',
      'This code expires in 15 minutes.',
    ].join('\n')
    const identityArn = getSesIdentityArn()
    await getSesClient().send(
      new SendEmailCommand({
        Source: from,
        Destination: { ToAddresses: [params.to] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: bodyText, Charset: 'UTF-8' } },
        },
        ...(identityArn != null && identityArn.length > 0
          ? { SourceArn: identityArn, FromArn: identityArn }
          : {}),
      }),
    )
  }

  async sendReminder(params: {
    to: string
    recipientName: string
    orgDisplayName: string
  }): Promise<void> {
    const from = getSesFromAddress()
    const subject = `Reminder: complete your questionnaire for ${params.orgDisplayName}`
    const bodyText = [
      `Hello ${params.recipientName},`,
      '',
      'This is a reminder to complete your assigned questionnaire.',
      '',
      'Please use the secure link we sent you previously to continue.',
      'If you cannot find that email, contact the sender to request a new link.',
      '',
      `— ${params.orgDisplayName}`,
    ].join('\n')
    const identityArn = getSesIdentityArn()
    await getSesClient().send(
      new SendEmailCommand({
        Source: from,
        Destination: { ToAddresses: [params.to] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: bodyText, Charset: 'UTF-8' } },
        },
        ...(identityArn != null && identityArn.length > 0
          ? { SourceArn: identityArn, FromArn: identityArn }
          : {}),
      }),
    )
  }

  async sendMarketingListOtp(params: {
    to: string
    code: string
    listName: string
  }): Promise<void> {
    const from = getSesFromAddress()
    const subject = marketingListOtpSubject(params.listName)
    const bodyText = [
      marketingListOtpNamingLine(params.listName),
      '',
      `Your verification code is: ${params.code}`,
      '',
      'This code expires in 15 minutes.',
    ].join('\n')
    const identityArn = getSesIdentityArn()
    await getSesClient().send(
      new SendEmailCommand({
        Source: from,
        Destination: { ToAddresses: [params.to] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: bodyText, Charset: 'UTF-8' } },
        },
        ...(identityArn != null && identityArn.length > 0
          ? { SourceArn: identityArn, FromArn: identityArn }
          : {}),
      }),
    )
  }

  async sendMarketingCsvInvite(params: {
    to: string
    linkUrl: string
    listName: string
  }): Promise<void> {
    const from = getSesFromAddress()
    const subject = marketingListInviteSubject(params.listName)
    const bodyText = [
      marketingListInviteFirstLine(params.listName),
      '',
      'Open this page and request a verification code:',
      params.linkUrl,
      '',
      'The code is not in this message. This invitation expires in 14 days.',
    ].join('\n')
    const identityArn = getSesIdentityArn()
    await getSesClient().send(
      new SendEmailCommand({
        Source: from,
        Destination: { ToAddresses: [params.to] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: bodyText, Charset: 'UTF-8' } },
        },
        ...(identityArn != null && identityArn.length > 0
          ? { SourceArn: identityArn, FromArn: identityArn }
          : {}),
      }),
    )
  }

  async sendMagicLink(params: MagicLinkEmailParams): Promise<void> {
    const from = getSesFromAddress()
    const subject = params.isReminder
      ? `Reminder: complete your questionnaire for ${params.orgDisplayName}`
      : params.isReissue
        ? `Updated link: your questionnaire for ${params.orgDisplayName}`
        : `Your questionnaire from ${params.orgDisplayName}`

    const bodyText = [
      `Hello ${params.recipientName},`,
      '',
      params.isReminder
        ? 'This is a reminder to complete your assigned questionnaire.'
        : 'You have been invited to complete a questionnaire.',
      '',
      `Open this secure link to continue:`,
      params.linkUrl,
      '',
      'This link is personal to you. Do not share it.',
      '',
      `— ${params.orgDisplayName}`,
    ].join('\n')

    const identityArn = getSesIdentityArn()
    await getSesClient().send(
      new SendEmailCommand({
        Source: from,
        Destination: { ToAddresses: [params.to] },
        Message: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: { Text: { Data: bodyText, Charset: 'UTF-8' } },
        },
        ...(identityArn != null && identityArn.length > 0
          ? { SourceArn: identityArn, FromArn: identityArn }
          : {}),
      }),
    )
  }
}

export const workflowEmailService = new WorkflowEmailService()
