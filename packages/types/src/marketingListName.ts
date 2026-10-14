/**
 * Marketing support list display names (QVR-56).
 *
 * Save-time rules live on `marketingListNameField`. These helpers are for
 * showing a stored name and for building a CSV filename. They do not collapse
 * spaces on the copy used for a duplicate save.
 */

const DISALLOWED_PATTERN =
  '[\\u0000-\\u001F\\u007F-\\u009F\\u2028\\u2029\\u202A-\\u202E\\u2066-\\u2069\\u200B-\\u200D\\uFEFF]'

const disallowedTest = new RegExp(DISALLOWED_PATTERN)
const disallowedStrip = new RegExp(DISALLOWED_PATTERN, 'g')

export const MARKETING_LIST_NAME_FALLBACK = 'your support list'
export const MARKETING_LIST_NAME_MAX_CODE_POINTS = 120
export const MARKETING_LIST_NAME_EDITOR_HINT =
  'Invited recipients see this name in emails, on the download page and in the file name.'
export const MARKETING_LIST_DOWNLOAD_HEADING = 'Download support list'
export const APEX_DOCUMENT_TITLE = 'Arrow Apex'

const FILENAME_SLUG_MAX = 60
const FILENAME_EMPTY_SLUG = 'support-list'

export function containsDisallowedMarketingListNameCharacter(value: string): boolean {
  return disallowedTest.test(value)
}

export function stripDisallowedMarketingListNameCharacters(value: string): string {
  return value.replace(disallowedStrip, '')
}

/** Strip disallowed characters, collapse whitespace, and trim. Empty becomes the fallback. */
export function marketingListDisplayName(name: string | null | undefined): string {
  const stripped = stripDisallowedMarketingListNameCharacters(name ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
  return stripped.length > 0 ? stripped : MARKETING_LIST_NAME_FALLBACK
}

function graphemeSegments(text: string): string[] {
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  return Array.from(segmenter.segment(text), (part) => part.segment)
}

/** Keep at most `max` graphemes. A cut keeps `max - 1` graphemes and appends `…`. */
export function truncateForDisplay(text: string, max = 80): string {
  const parts = graphemeSegments(text)
  if (parts.length <= max) return text
  return `${parts.slice(0, Math.max(0, max - 1)).join('')}…`
}

/**
 * Longest grapheme prefix whose code-point length is at most `max`.
 * No ellipsis. Does not split a surrogate pair, emoji, or combining sequence.
 */
export function truncateToCodePoints(text: string, max: number): string {
  const parts = graphemeSegments(text)
  let out = ''
  let count = 0
  for (const part of parts) {
    const next = Array.from(part).length
    if (count + next > max) break
    out += part
    count += next
  }
  return out
}

/**
 * Slug the stripped name. Do not apply the `your support list` display fallback:
 * an empty slug is `support-list`, so `listFilename('', now)` stays
 * `support-list_<Chicago date>.csv`.
 */
/** Keep ASCII code points. A regex range from U+0000 trips no-control-regex. */
function dropNonAscii(value: string): string {
  let out = ''
  for (const char of value) {
    if (char.charCodeAt(0) <= 0x7f) out += char
  }
  return out
}

function filenameSlug(name: string): string {
  const stripped = dropNonAscii(
    stripDisallowedMarketingListNameCharacters(name)
      .normalize('NFC')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFKD'),
  )
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  const capped = stripped.slice(0, FILENAME_SLUG_MAX).replace(/^-+|-+$/g, '')
  return capped.length > 0 ? capped : FILENAME_EMPTY_SLUG
}

function chicagoCivilDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function listFilename(name: string, now: Date): string {
  return `${filenameSlug(name)}_${chicagoCivilDate(now)}.csv`
}

/** `Copy of <stored>`, NFC, strip disallowed, trim ends, then a grapheme-safe 120 cut. */
export function marketingListCopyName(storedName: string): string {
  const prefixed = stripDisallowedMarketingListNameCharacters(`Copy of ${storedName}`)
    .normalize('NFC')
    .trim()
  return truncateToCodePoints(prefixed, MARKETING_LIST_NAME_MAX_CODE_POINTS)
}

export function marketingListInviteSubject(storedName: string): string {
  return `Support list download: ${truncateForDisplay(marketingListDisplayName(storedName))}`
}

export function marketingListInviteFirstLine(storedName: string): string {
  return `The marketing support list "${marketingListDisplayName(storedName)}" is ready for you to download.`
}

export function marketingListOtpSubject(storedName: string): string {
  return `Your verification code for ${truncateForDisplay(marketingListDisplayName(storedName))}`
}

export function marketingListOtpNamingLine(storedName: string): string {
  return `This code unlocks the marketing support list "${marketingListDisplayName(storedName)}".`
}

export function marketingListDownloadPresentation(listName: string | null | undefined): {
  heading: string
  title: string | null
  documentTitle: string | null
} {
  if (listName == null || listName.trim().length === 0) {
    return { heading: MARKETING_LIST_DOWNLOAD_HEADING, title: null, documentTitle: null }
  }
  const display = marketingListDisplayName(listName)
  const truncated = truncateForDisplay(display)
  return {
    heading: `${MARKETING_LIST_DOWNLOAD_HEADING}: ${truncated}`,
    title: display,
    documentTitle: truncated,
  }
}
