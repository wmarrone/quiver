import { isSunoInboundKey } from '@quiver/types'

/** Split, archive, and Sage writes only. Overwriting the drop prefix is a loop in prod. */
export function assertNotInboundPut(key: string): void {
  if (isSunoInboundKey(key)) {
    throw new Error(`suno-split: refuse Put to inbound key=${key}`)
  }
}
