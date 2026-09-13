import type { CdrInboundDropRow, CdrInboundInboxObject } from '@quiver/types'

export type InboxPresence = 'in_inbox' | 'archived' | 'unknown'

export function isDropInInbox(
  drop: Pick<CdrInboundDropRow, 'sourceKey' | 'sourceVersionId'>,
  objects: readonly CdrInboundInboxObject[],
): boolean {
  return objects.some((obj) => {
    if (obj.key !== drop.sourceKey) return false
    if (obj.versionId == null || obj.versionId.length === 0) return true
    return obj.versionId === drop.sourceVersionId
  })
}

/** Only in-inbox / archived when List succeeded. Loading, error, and unconfigured stay unknown. */
export function inboxPresenceForDrop(
  drop: Pick<CdrInboundDropRow, 'sourceKey' | 'sourceVersionId'>,
  inbox: { configured?: boolean; objects?: readonly CdrInboundInboxObject[] } | undefined,
): InboxPresence {
  if (inbox?.configured !== true) return 'unknown'
  return isDropInInbox(drop, inbox.objects ?? []) ? 'in_inbox' : 'archived'
}
