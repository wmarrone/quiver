import { endPresenterSessionNow } from './presenterRuntime'

type ActAsClient = {
  me: { startImpersonation: (userId: number) => Promise<unknown> }
}

/**
 * Ends an open presenter session before the staff view becomes someone else's (AC-78).
 * The session stays ended if impersonation then fails. That is the safe direction.
 */
export async function beginActAs(client: ActAsClient, userId: number): Promise<void> {
  await endPresenterSessionNow('acting_as_change')
  await client.me.startImpersonation(userId)
}
