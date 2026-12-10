import type { CredentialTypeKey } from '../credentialTypes.js'
import type { ExternalCredentialHostTypeKey } from '../externalCredentialHostTypes.js'

/**
 * Linked vendor contract state on an external credential response (QVR-201).
 * - `{ visible: true, slug, active, needsRelink }`: caller can read the linked contract
 *   (same readability check as `GET /api/vendor-contracts/:slug`, including unit scope).
 *   Carries no contract description, vendor, or end date (BH201B-4).
 * - `{ visible: false }`: a link exists, but the caller cannot read the linked contract
 *   (BH201P-4). Carries no slug, active flag, or needs-relink flag.
 */
export type ExternalCredentialLinkedContract =
  | {
      visible: true
      slug: string
      active: boolean
      needsRelink: boolean
    }
  | {
      visible: false
    }

/** HTTP API DTOs for `/api/external-credentials`. */
export type ExternalCredentialResponse = {
  id: number
  slug: string
  orgId: number
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
  hostLabel: string
  /** Null for pre-existing legacy rows (shown blank) or unknown stored codes (see `credentialTypeUnknown`). */
  credentialType: CredentialTypeKey | null
  /** `Unknown (code N)` when a non-null stored code is not in the catalog; null when absent or known. */
  credentialTypeUnknown: string | null
  /** Optional linked vendor contract (practice/location hosts only), or null when unlinked. */
  linkedContract: ExternalCredentialLinkedContract | null
  label: string
  portalUrl: string | null
  username: string | null
  /** Masked preview of the current password (never the secret). */
  passwordPreview: string
  passwordRotatedAt: string | null
  notes: string | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
  /** Whether the server allows this caller to reveal this credential's password. */
  canReveal: boolean
  /** Whether the server allows this caller to edit, rotate, or deactivate this credential row. */
  canWrite: boolean
}

export type ExternalCredentialRotationResponse = {
  id: number
  rotatedAt: string
  rotatedByUserSlug: string | null
  /** Preview after this rotation — not the secret. */
  passwordPreview: string
  note: string | null
  /** Whether the server allows this caller to reveal the parent credential (same value on every row). */
  canReveal: boolean
}

export type CreateExternalCredentialRequest = {
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
  credentialType: CredentialTypeKey
  /** Optional linked vendor contract slug (practice/location hosts only). */
  linkedContractSlug?: string | null
  label: string
  portalUrl?: string | null
  username?: string | null
  password: string
  notes?: string | null
  /** Optional note stored on the initial rotation history row. */
  rotationNote?: string | null
  orgId?: never
}

export type PatchExternalCredentialRequest = {
  label?: string
  portalUrl?: string | null
  username?: string | null
  notes?: string | null
  credentialType?: CredentialTypeKey
  /** Omit to leave untouched; null to unlink; slug to set or repoint link. */
  linkedContractSlug?: string | null
  orgId?: never
}

export type RotateExternalCredentialSecretRequest = {
  password: string
  username?: string | null
  note?: string | null
}

export type RevealExternalCredentialResponse = {
  username: string | null
  password: string
}
