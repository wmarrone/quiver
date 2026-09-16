export type SessionSignals = {
  loginChromeVisible: boolean
  appChromeVisible: boolean
}

export type IdentitySignals = {
  staff?: string
  practice?: string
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
  | { kind: 'observed'; staff: string; practice: string }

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
