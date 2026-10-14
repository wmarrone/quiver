import { describe, expect, it } from 'vitest'
import { nameField } from '../schemas/_fields.js'
import {
  marketingGuestStartResponseSchema,
  marketingListNameField,
} from '../schemas/marketingSupportLists.js'
import {
  MARKETING_LIST_DOWNLOAD_HEADING,
  MARKETING_LIST_NAME_EDITOR_HINT,
  MARKETING_LIST_NAME_FALLBACK,
  listFilename,
  marketingListCopyName,
  marketingListDisplayName,
  marketingListDownloadPresentation,
  marketingListInviteFirstLine,
  marketingListInviteSubject,
  marketingListOtpNamingLine,
  marketingListOtpSubject,
  truncateForDisplay,
  truncateToCodePoints,
} from '../marketingListName.js'

const CHICAGO_BOUNDARY = new Date('2026-10-15T04:30:00.000Z')
const EMOJI = '😀'

describe('marketingListDisplayName', () => {
  it('strips the deny-list, collapses whitespace, and falls back when nothing remains', () => {
    const hostile = ` North  Clinic\r\n\u2028\u0085\u202E\u200B\uFEFF `
    expect(marketingListDisplayName(hostile)).toBe('North Clinic')
    expect(marketingListDisplayName('North\tClinic')).toBe('NorthClinic')
    expect(marketingListDisplayName('   ')).toBe(MARKETING_LIST_NAME_FALLBACK)
    expect(marketingListDisplayName('\u200B\u200C\u200D')).toBe(MARKETING_LIST_NAME_FALLBACK)
    expect(marketingListDisplayName(null)).toBe(MARKETING_LIST_NAME_FALLBACK)
    expect(marketingListDisplayName('North  Clinic')).toBe('North Clinic')
  })
})

describe('truncateForDisplay', () => {
  it('cuts on graphemes for emoji, a non-BMP pair, and a combining sequence', () => {
    expect(truncateForDisplay('short')).toBe('short')
    const emoji = EMOJI.repeat(81)
    expect(truncateForDisplay(emoji)).toBe(`${EMOJI.repeat(79)}…`)
    const pair = '𝄞'.repeat(81)
    expect(truncateForDisplay(pair, 80)).toBe(`${'𝄞'.repeat(79)}…`)
    const mark = 'e\u0301'.repeat(81)
    expect(truncateForDisplay(mark, 80)).toBe(`${'e\u0301'.repeat(79)}…`)
  })

  it('does not throw on a lone surrogate', () => {
    expect(() => truncateForDisplay('ab\uD800cd', 80)).not.toThrow()
    expect(truncateForDisplay('ab\uD800cd', 80)).toBe('ab\uD800cd')
  })
})

describe('truncateToCodePoints', () => {
  it('keeps a 120-code-point name that a UTF-16 slice would split', () => {
    const name = `${'a'.repeat(119)}${EMOJI}`
    expect(Array.from(name).length).toBe(120)
    expect(name.length).toBe(121)
    expect(truncateToCodePoints(name, 120)).toBe(name)
    expect(name.slice(0, 120)).not.toBe(name)
    const dropped = truncateToCodePoints(`${'a'.repeat(119)}e\u0301`, 120)
    expect(dropped).toBe('a'.repeat(119))
    expect(dropped.endsWith('e')).toBe(false)
  })

  it('does not throw on a lone surrogate', () => {
    expect(() => truncateToCodePoints('ab\uD800', 120)).not.toThrow()
  })
})

describe('listFilename', () => {
  it('slugs punctuation, drops non-latin and emoji, caps 60, and uses the Chicago date', () => {
    expect(listFilename('Hearing Aid Upgrades (2025+)', CHICAGO_BOUNDARY)).toBe(
      'hearing-aid-upgrades-2025_2026-10-14.csv',
    )
    expect(listFilename('../', CHICAGO_BOUNDARY)).toBe('support-list_2026-10-14.csv')
    expect(listFilename(EMOJI, CHICAGO_BOUNDARY)).toBe('support-list_2026-10-14.csv')
    expect(listFilename('東京', CHICAGO_BOUNDARY)).toBe('support-list_2026-10-14.csv')
    expect(listFilename('', CHICAGO_BOUNDARY)).toBe('support-list_2026-10-14.csv')
    expect(listFilename(`${'a'.repeat(59)} b`, CHICAGO_BOUNDARY)).toBe(
      `${'a'.repeat(59)}_2026-10-14.csv`,
    )
    expect(listFilename('a'.repeat(60), CHICAGO_BOUNDARY)).toBe(`${'a'.repeat(60)}_2026-10-14.csv`)
    expect(listFilename('Café', CHICAGO_BOUNDARY)).toBe('cafe_2026-10-14.csv')
  })
})

describe('marketing list copy', () => {
  it('uses the locked subject, naming line, heading, and editor hint', () => {
    expect(marketingListInviteSubject('North Clinic Recall')).toBe(
      'Support list download: North Clinic Recall',
    )
    expect(marketingListInviteFirstLine('North Clinic Recall')).toBe(
      'The marketing support list "North Clinic Recall" is ready for you to download.',
    )
    expect(marketingListOtpSubject('North Clinic Recall')).toBe(
      'Your verification code for North Clinic Recall',
    )
    expect(marketingListOtpNamingLine('North Clinic Recall')).toBe(
      'This code unlocks the marketing support list "North Clinic Recall".',
    )
    expect(marketingListDownloadPresentation(null)).toEqual({
      heading: MARKETING_LIST_DOWNLOAD_HEADING,
      title: null,
      documentTitle: null,
    })
    expect(marketingListDownloadPresentation('  ')).toEqual({
      heading: MARKETING_LIST_DOWNLOAD_HEADING,
      title: null,
      documentTitle: null,
    })
    const named = marketingListDownloadPresentation(`${'a'.repeat(81)}`)
    expect(named.heading).toBe(`${MARKETING_LIST_DOWNLOAD_HEADING}: ${'a'.repeat(79)}…`)
    expect(named.title).toBe('a'.repeat(81))
    expect(named.documentTitle).toBe(`${'a'.repeat(79)}…`)
    expect(MARKETING_LIST_NAME_EDITOR_HINT).toBe(
      'Invited recipients see this name in emails, on the download page and in the file name.',
    )
  })

  it('strips disallowed characters before the grapheme-safe cut', () => {
    expect(marketingListCopyName(`North\r\nClinic${EMOJI}`)).toBe(`Copy of NorthClinic${EMOJI}`)
  })
})

describe('marketingListNameField', () => {
  it('rejects controls, bidi, and zero-width, and counts code points', () => {
    expect(marketingListNameField.safeParse('').error?.issues[0]?.message).toBe('name is required')
    expect(marketingListNameField.safeParse('   ').error?.issues[0]?.message).toBe(
      'name is required',
    )
    expect(marketingListNameField.safeParse('a'.repeat(121)).error?.issues[0]?.message).toBe(
      'name is too long',
    )
    expect(marketingListNameField.parse('a'.repeat(120))).toBe('a'.repeat(120))
    expect(marketingListNameField.parse(`${'a'.repeat(119)}${EMOJI}`)).toBe(
      `${'a'.repeat(119)}${EMOJI}`,
    )
    for (const sample of [
      'North\rClinic',
      'North\nClinic',
      'North\u2028Clinic',
      'North\u0085Clinic',
      'North\u202EClinic',
      'North\u200BClinic',
      'North\u2066Clinic',
    ]) {
      expect(marketingListNameField.safeParse(sample).error?.issues[0]?.message).toBe(
        'name contains characters that are not allowed',
      )
    }
    expect(marketingListNameField.parse('  e\u0301  ')).toBe('\u00e9')
    expect(marketingListNameField.parse('North  Clinic')).toBe('North  Clinic')
  })

  it('leaves the shared name field unchanged', () => {
    expect(nameField(120).parse('North  Clinic')).toBe('North Clinic')
  })
})

describe('marketingGuestStartResponseSchema', () => {
  it('accepts a missing listName and does not run the name field on a legacy value', () => {
    expect(
      marketingGuestStartResponseSchema.parse({ grantSlug: 'grantslugaaaaaaaaaaaaaa' }),
    ).toEqual({ grantSlug: 'grantslugaaaaaaaaaaaaaa' })
    expect(
      marketingGuestStartResponseSchema.parse({
        grantSlug: 'grantslugaaaaaaaaaaaaaa',
        listName: 'North\rClinic',
      }).listName,
    ).toBe('North\rClinic')
  })
})
