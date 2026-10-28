import { FAKE_FORMAT_REGEX, isFakeFormat } from '../transform/fakeFormats.js'

export { FAKE_FORMAT_REGEX, isFakeFormat }

export function matchesFakeFormat(format: string, value: string): boolean {
  if (!isFakeFormat(format)) return false
  return FAKE_FORMAT_REGEX[format].test(value)
}
