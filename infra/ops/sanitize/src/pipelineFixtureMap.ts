export const MAP_YAML = `map_version: 5
entries:
  - table: session_row
    class: delete_rows
    action: delete_rows
    semantic_role: session_or_token
    identifies: none
    notes: Session rows are deleted and the empty table remains.
  - table: session_row
    column: id
    action: delete_rows
    semantic_role: operational_metadata
    identifies: none
    notes: Covered by the table-level delete.
  - table: audit_log
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: audit_log
    column: details
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: JSON secret becomes an empty object.
  - table: org_ehr_connection
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: org_ehr_connection
    column: bearer_token_preview
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: Text secret becomes an empty string.
  - table: workflow_access_grant
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: workflow_access_grant
    column: token_hash
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: Token hash becomes a 64 hex digest.
  - table: org_relationship
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: org_relationship
    column: owner_active_target
    action: keep
    semantic_role: quiver_surrogate
    identifies: organization
    notes: Generated owner column is not assigned.
  - table: org_relationship
    column: mystery_gen
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: A generated column the sanitizer does not name.
  - table: rpt
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: rpt
    column: location_id
    action: structural_remap
    remap_format: sentinel_location
    semantic_role: quiver_surrogate
    identifies: location
    notes: Sentinels at negative one and zero stay.
  - table: widget
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: widget
    column: id
    action: structural_remap
    remap_format: sentinel_location
    semantic_role: quiver_surrogate
    identifies: none
    notes: Auto increment is checked after the stats expiry reset.
  - table: auth_domain
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: auth_domain
    column: domain
    action: keep
    rewrite: auth_domain_impersonation
    semantic_role: env_bound_config
    identifies: organization
    notes: Customer auth domains are rewritten.
  - table: patient
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: patient
    column: state
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: State bytes are compared.
  - table: patient
    column: country
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: Country bytes are compared.
  - table: patient
    column: date_of_birth
    action: keep
    generalize: dob_month_cap90
    semantic_role: quasi_identifier
    identifies: patient
    notes: Day of birth is the first of the month.
  - table: patient
    column: postal_code
    action: keep
    generalize: zip3_min_pop
    semantic_role: quasi_identifier
    identifies: patient
    notes: Postal codes are reduced to ZIP3.
  - table: patient
    column: starts_at
    action: non_phi
    semantic_role: clinical_chronology
    identifies: none
    notes: A bad stored time is blanked at write time.
  - table: person
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: person
    column: phone
    action: scrub_fake
    fake_format: phone
    semantic_role: direct_identifier
    identifies: patient
    notes: Phone numbers are replaced with fakes.
`
