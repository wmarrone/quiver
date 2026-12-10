import type { ExternalCredentialHostTypeKey } from '../externalCredentialHostTypes.js'

/** HTTP API DTOs for `/api/external-credentials`. */
export type ExternalCredentialResponse = {
  id: number
  slug: string
  orgId: number
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
  hostLabel: string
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
