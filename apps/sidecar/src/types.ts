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

export type PageClass =
  | 'login'
  | 'scheduler'
  | 'patient_detail'
  | 'visit_detail'
  | 'other'
  | 'unknown'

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
      page: PageClass
      identity: IdentityView
    }
