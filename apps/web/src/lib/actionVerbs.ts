/**
 * Action-verb copy for apps/web.
 *
 * Destructive / association verbs (keep these distinct — do not rename across the app):
 * - Delete = permanent removal
 * - Remove = detach an association (e.g. document link, membership)
 * - Deactivate = soft-disable an entity that can later be reactivated
 *
 * Form submit verbs: keep pending labels aligned with the idle verb
 * (Add → Adding…, Create → Creating…, Save → Saving…).
 *
 * Domain nouns: prefer “location” in UI for the location entity. Billing tables
 * previously said “Clinic”; that label is reserved for clinic-type classification
 * (e.g. location list “Clinic type”), not the location column on invoices.
 */

export const PENDING_ACTION = {
  add: 'Adding…',
  create: 'Creating…',
  save: 'Saving…',
  delete: 'Deleting…',
  remove: 'Removing…',
  deactivate: 'Deactivating…',
} as const

export type PendingAction = keyof typeof PENDING_ACTION
