export interface CommunicationMethodDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Quiver-normalized patient-contact channel vocabulary for
 * `cdr_patient.preferred_communication_method`. DB stores `code`; API/UI use
 * `key`.
 *
 * Vendor-specific codes (e.g. Suno's `preferred_communication_method`) are
 * mapped to these keys in the EHR adapter — see
 * `apps/api/src/cdr/adapters/suno/sunoCodeSets.ts`.
 *
 * Note: `do_not_contact` is a stated **preference**; it does not by itself
 * suppress outreach. Use the boolean `cdr_patient.do_not_email` /
 * `do_not_message` flags as the enforcement signal.
 */
export const COMMUNICATION_METHODS: readonly CommunicationMethodDefinition[] = [
  {
    code: 1,
    key: 'text_sms',
    name: 'Text / SMS',
    description: 'Text-message (SMS) is the patient-preferred channel.',
  },
  {
    code: 2,
    key: 'email',
    name: 'Email',
    description: 'Email is the patient-preferred channel.',
  },
  {
    code: 3,
    key: 'voice_call',
    name: 'Voice Call',
    description: 'Voice phone call is the patient-preferred channel.',
  },
  {
    code: 4,
    key: 'direct_mail',
    name: 'Direct Mail',
    description: 'Postal direct mail is the patient-preferred channel.',
  },
  {
    code: 5,
    key: 'do_not_contact',
    name: 'Do Not Contact',
    description:
      'Patient prefers no outbound contact (informational; see do_not_email / do_not_message for enforcement).',
  },
  {
    code: 6,
    key: 'fax',
    name: 'Fax',
    description: 'Fax is the patient-preferred channel.',
  },
] as const

export type CommunicationMethodKey = (typeof COMMUNICATION_METHODS)[number]['key']

export const COMMUNICATION_METHOD_BY_CODE: ReadonlyMap<number, CommunicationMethodDefinition> =
  new Map(COMMUNICATION_METHODS.map((t) => [t.code, t]))

export const COMMUNICATION_METHOD_BY_KEY: ReadonlyMap<string, CommunicationMethodDefinition> =
  new Map(COMMUNICATION_METHODS.map((t) => [t.key, t]))

export function isCommunicationMethodKey(value: string): value is CommunicationMethodKey {
  return COMMUNICATION_METHOD_BY_KEY.has(value)
}
