export function purposeCheck(purpose: string): void {
  if (purpose.length > 200) throw new Error('purpose is longer than 200 characters')
  if (/\S+@\S+/.test(purpose)) throw new Error('purpose looks like an email')
  if (/https?:\/\//i.test(purpose)) throw new Error('purpose looks like a URL')
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(purpose)) {
    throw new Error('purpose looks like a GUID')
  }
  if (/\d{6,}/.test(purpose)) throw new Error('purpose has a run of 6 or more digits')
}
