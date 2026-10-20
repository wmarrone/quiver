export function handleNoahEsFieldRequirements(eventId: string): 'field_requirements_logged' {
  console.error(`[noah-es] field requirements eventId=${eventId}`)
  return 'field_requirements_logged'
}
