import { SendEmailCommand, SESClient } from '@aws-sdk/client-ses'
import { mockClient } from 'aws-sdk-client-mock'
import {
  marketingListDisplayName,
  marketingListInviteFirstLine,
  marketingListInviteSubject,
  marketingListOtpNamingLine,
  marketingListOtpSubject,
  truncateForDisplay,
} from '@quiver/types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { workflowEmailService } from '../WorkflowEmailService.js'

const ses = mockClient(SESClient)
const EMOJI = '😀'

function sentInputs() {
  return ses.commandCalls(SendEmailCommand).map((call) => call.args[0].input)
}

function subjectHasHeaderUnsafeCharacter(subject: string): boolean {
  for (const char of subject) {
    const codePoint = char.codePointAt(0) ?? 0
    if (codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f)) return true
    if (codePoint === 0x2028 || codePoint === 0x2029) return true
    if (codePoint >= 0x202a && codePoint <= 0x202e) return true
  }
  return false
}

describe('marketing list mail', () => {
  beforeEach(() => {
    ses.reset()
    ses.on(SendEmailCommand).resolves({})
  })

  it('sends two invites with different subjects that each name that list', async () => {
    await workflowEmailService.sendMarketingCsvInvite({
      to: 'same@example.com',
      linkUrl: 'http://localhost:3003/m#grantslugaaaaaaaaaaaaaa',
      listName: 'North Clinic Recall',
    })
    await workflowEmailService.sendMarketingCsvInvite({
      to: 'same@example.com',
      linkUrl: 'http://localhost:3003/m#grantslugbbbbbbbbbbbbbb',
      listName: 'Hearing Aid Upgrades (2025+)',
    })
    const inputs = sentInputs()
    const subjects = inputs.map((input) => input.Message?.Subject?.Data)
    expect(subjects).toEqual([
      'Support list download: North Clinic Recall',
      'Support list download: Hearing Aid Upgrades (2025+)',
    ])
    expect(new Set(subjects).size).toBe(2)
    expect(inputs[0]?.Message?.Body?.Text?.Data).toContain(
      'The marketing support list "North Clinic Recall" is ready for you to download.',
    )
    expect(inputs[1]?.Message?.Body?.Text?.Data).toContain('Hearing Aid Upgrades (2025+)')
    expect(inputs[0]?.Message?.Body?.Text?.Data).toContain(
      'http://localhost:3003/m#grantslugaaaaaaaaaaaaaa',
    )
    expect(inputs[0]?.Message?.Body?.Text?.Data).toContain('The code is not in this message.')
    expect(inputs[0]?.Message?.Body?.Text?.Data).toContain('14 days')
  })

  it('names the marketing code and leaves the care verification email unchanged', async () => {
    await workflowEmailService.sendMarketingListOtp({
      to: 'guest@example.com',
      code: '123456',
      listName: 'North Clinic Recall',
    })
    await workflowEmailService.sendVerificationOtp({
      to: 'ada@example.com',
      recipientName: 'Ada',
      code: '654321',
    })
    const [marketing, care] = sentInputs()
    expect(marketing?.Message?.Subject?.Data).toBe(marketingListOtpSubject('North Clinic Recall'))
    expect(marketing?.Message?.Body?.Text?.Data).toBe(
      [
        marketingListOtpNamingLine('North Clinic Recall'),
        '',
        'Your verification code is: 123456',
        '',
        'This code expires in 15 minutes.',
      ].join('\n'),
    )
    expect(care?.Message?.Subject?.Data).toBe('Your verification code')
    expect(care?.Message?.Body?.Text?.Data).toBe(
      [
        'Hello Ada,',
        '',
        'Your verification code is: 654321',
        '',
        'This code expires in 15 minutes.',
      ].join('\n'),
    )
  })

  it('scopes the marketing code to the configured SES identity', async () => {
    process.env.SES_IDENTITY_ARN = 'arn:aws:ses:us-east-2:000000000000:identity/example.com'
    try {
      await workflowEmailService.sendMarketingListOtp({
        to: 'guest@example.com',
        code: '123456',
        listName: 'North Clinic Recall',
      })
    } finally {
      delete process.env.SES_IDENTITY_ARN
    }
    const input = sentInputs()[0]
    expect(input?.SourceArn).toBe('arn:aws:ses:us-east-2:000000000000:identity/example.com')
    expect(input?.FromArn).toBe('arn:aws:ses:us-east-2:000000000000:identity/example.com')
    expect(input).not.toHaveProperty('RawMessage')
  })

  it('sends a hostile name as a clean truncated simple UTF-8 message', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const hostile = `<script>alert("x")</script>\u202E\u2028\r\n${'n'.repeat(100)}${EMOJI}`
    let logged = '[]'
    try {
      await workflowEmailService.sendMarketingCsvInvite({
        to: 'guest@example.com',
        linkUrl: 'http://localhost:3003/m#grantslugaaaaaaaaaaaaaa',
        listName: hostile,
      })
      await workflowEmailService.sendMarketingListOtp({
        to: 'guest@example.com',
        code: '123456',
        listName: hostile,
      })
    } finally {
      logged = JSON.stringify([...errorSpy.mock.calls, ...logSpy.mock.calls])
      errorSpy.mockRestore()
      logSpy.mockRestore()
    }
    const [invite, otp] = sentInputs()
    for (const input of [invite, otp]) {
      expect(input?.Message?.Subject?.Charset).toBe('UTF-8')
      expect(input?.Message?.Body?.Text?.Charset).toBe('UTF-8')
      expect(input?.Message).toBeDefined()
      expect(input).not.toHaveProperty('RawMessage')
      const subject = input?.Message?.Subject?.Data ?? ''
      const text = input?.Message?.Body?.Text?.Data ?? ''
      expect(subjectHasHeaderUnsafeCharacter(subject)).toBe(false)
      expect(text).not.toContain('\r')
      expect(text).not.toContain('\u2028')
      expect(text).not.toContain('\u202E')
      expect(subject.endsWith('…')).toBe(true)
      const outside = JSON.stringify({ ...input, Message: undefined })
      expect(outside).not.toContain('<script>')
      expect(outside).not.toContain(hostile)
    }
    expect(invite?.Message?.Subject?.Data).toBe(marketingListInviteSubject(hostile))
    expect(invite?.Message?.Subject?.Data).toBe(
      `Support list download: ${truncateForDisplay(marketingListDisplayName(hostile))}`,
    )
    expect(
      invite?.Message?.Body?.Text?.Data?.startsWith(marketingListInviteFirstLine(hostile)),
    ).toBe(true)
    expect(otp?.Message?.Subject?.Data).toBe(marketingListOtpSubject(hostile))
    expect(logged).not.toContain('<script>')
    expect(logged).not.toContain('North')
  })
})
