import type { NoahReadableNotDisplayedReason } from '@quiver/types'

function noahNotDisplayedText(reason: NoahReadableNotDisplayedReason): string {
  switch (reason) {
    case 'no_view_for_record':
      return 'Not displayed. This record type has no clinician view yet.'
    case 'parse_rejected':
    case 'unparsed':
      return 'Not displayed. This record could not be read.'
    case 'encrypted_only':
      return 'Encrypted. The manufacturer stored this record in a private section Quiver does not read.'
    case 'empty':
      return 'Not displayed. No fields Quiver can show.'
  }
}

export function NoahNotDisplayedRow({ reason }: { reason: NoahReadableNotDisplayedReason }) {
  return <p className="text-muted-foreground text-sm">{noahNotDisplayedText(reason)}</p>
}
