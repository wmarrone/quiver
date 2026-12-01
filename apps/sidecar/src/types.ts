export type SessionSignals = {
  loginChromeVisible: boolean
  appChromeVisible: boolean
}

/** Blackhat Ask A + Ask B allowlist. Do not add patient/chart fields. */
export type IdentitySignals = {
  staff?: string
  staffId?: string
  staffEmail?: string
  practice?: string
  practiceId?: string
  clinicId?: string
}

export type SessionClass = 'signed_out' | 'signed_in' | 'unknown'

export type StaffIdentityMatch = 'not_observed' | 'match' | 'mismatch'

/** Ids named from the word in front of a digit segment. */
export type RouteParams = Record<string, string>

export type ClassifiedRoute = {
  route: string
  params: RouteParams
}

export type IdentityView =
  | { kind: 'not_observed' }
  | {
      kind: 'practice_only'
      practice: string
      practiceId?: string
      clinicId?: string
    }
  | {
      kind: 'observed'
      staff: string
      staffId?: string
      staffEmail?: string
      practice: string
      practiceId?: string
      clinicId?: string
    }

export type PanelState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | {
      kind: 'ready'
      originOk: boolean
      session: SessionClass
      route: string
      params: RouteParams
      identity: IdentityView
    }
