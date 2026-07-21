export interface UserProvisioningStatusDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/**
 * Provisioning lifecycle for platform `user` rows.
 * DB stores `code`; API/UI use `key`.
 */
export const USER_PROVISIONING_STATUSES: readonly UserProvisioningStatusDefinition[] = [
  {
    code: 1,
    key: 'ehr_imported',
    name: 'EHR — not invited',
    description: 'Created from an EHR staff record; not yet invited to the platform.',
  },
  {
    code: 2,
    key: 'invited',
    name: 'Invited',
    description: 'Has an email and can be invited / has been invited; not yet logged in.',
  },
  {
    code: 3,
    key: 'active',
    name: 'Active',
    description: 'Has completed Cognito binding / logged in at least once.',
  },
] as const

export type UserProvisioningStatusKey = (typeof USER_PROVISIONING_STATUSES)[number]['key']

export const USER_PROVISIONING_STATUS_BY_CODE: ReadonlyMap<
  number,
  UserProvisioningStatusDefinition
> = new Map(USER_PROVISIONING_STATUSES.map((t) => [t.code, t]))

export const USER_PROVISIONING_STATUS_BY_KEY: ReadonlyMap<
  string,
  UserProvisioningStatusDefinition
> = new Map(USER_PROVISIONING_STATUSES.map((t) => [t.key, t]))

export function isUserProvisioningStatusKey(value: string): value is UserProvisioningStatusKey {
  return USER_PROVISIONING_STATUS_BY_KEY.has(value)
}
