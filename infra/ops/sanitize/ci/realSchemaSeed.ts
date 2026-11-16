import type { Connection } from 'mysql2/promise'

/** Synthetic rows for the real-schema transform. The integration test and the image check share this seed. */

const KEEP_TABLES = new Set(['typeorm_migrations', 'typeorm_metadata', 'feature_default'])

export async function resetAndSeed(conn: Connection): Promise<void> {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await clearTables(conn)
  await seedIdentity(conn)
  await seedPatients(conn)
  await seedMeasureAndNoise(conn)
  await seedConsent(conn)
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
}

async function clearTables(conn: Connection): Promise<void> {
  const [helpers] = await conn.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE '\\_sanitize\\_%'",
  )
  for (const row of helpers as { name: string }[]) {
    await conn.query(`DROP TABLE \`${row.name}\``)
  }
  const [tables] = await conn.query(
    "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'",
  )
  for (const row of tables as { name?: string; TABLE_NAME?: string }[]) {
    const name = String(row.name ?? row.TABLE_NAME)
    if (!KEEP_TABLES.has(name)) await conn.query(`TRUNCATE TABLE \`${name}\``)
  }
}

async function seedIdentity(conn: Connection): Promise<void> {
  await conn.query(
    'INSERT INTO `org` (`id`, `slug`, `name`, `type`) VALUES (1, ?, ?, 0), (2, ?, ?, 1)',
    ['plat-org-0001', 'Platform Org', 'real-clinic-0002', 'Real Clinic Audiology'],
  )
  await conn.query(
    'INSERT INTO `user` (`id`, `slug`, `email`, `first_name`, `last_name`, `org_id`, `cognito_sub`) VALUES (1, ?, ?, ?, ?, 1, ?), (2, ?, ?, ?, ?, 2, ?)',
    [
      'user-plat-0001',
      'pat.platform@platform.example',
      'Pat',
      'Platform',
      'sub-platform-0001',
      'user-clin-0002',
      'clinton@realpractice.org',
      'Clinton',
      'Clinician',
      'sub-clinic-0002',
    ],
  )
  await conn.query(
    'INSERT INTO `auth_domain` (`id`, `slug`, `org_id`, `domain`, `provider_type`, `provider_config`, `oidc_client_secret_ciphertext`) VALUES (1, ?, 1, ?, ?, ?, NULL), (2, ?, 2, ?, ?, ?, ?)',
    [
      'authd-plat-0001',
      'platform.example',
      'cognito_native',
      '{}',
      'authd-clin-0002',
      'realpractice.org',
      'oidc',
      JSON.stringify({
        issuer: 'https://idp.realpractice.org',
        clientSecret: 'oidc-client-secret-value',
      }),
      'oidc-client-secret-value',
    ],
  )
  await conn.query(
    'INSERT INTO `cdr_ingestion_run` (`id`, `slug`, `org_id`, `import_mechanism`, `started_at`) VALUES (1, ?, 2, 1, ?)',
    ['ingest-run-0001', '2026-01-01 00:00:00.000'],
  )
  await conn.query(
    'INSERT INTO `cdr_source_capture` (`id`, `slug`, `org_id`, `ehr_record_kind`, `first_run_id`, `last_run_id`, `first_seen_at`, `last_seen_at`, `payload_hash`) VALUES (1, ?, 2, ?, 1, 1, ?, ?, ?)',
    [
      'capture-0001',
      'patient',
      '2026-01-01 00:00:00.000',
      '2026-01-01 00:00:00.000',
      'a'.repeat(64),
    ],
  )
}

async function seedPatients(conn: Connection): Promise<void> {
  const patient =
    'INSERT INTO `cdr_patient` (`id`, `slug`, `org_id`, `source_capture_id`, `ehr_id`, `noah_patient_guid`, `given_name`, `family_name`, `display_full_name`, `date_of_birth`, `email`, `phone`, `address_line1`, `city`, `country`, `postal_code`) VALUES (?, ?, 2, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  const guid = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`
  await conn.query(patient, [
    1,
    'patient-0001',
    'EHR-100',
    guid(1),
    'Zelda',
    'Quillfeather',
    'Zelda Quillfeather',
    '1990-06-15',
    'zelda.quillfeather@gmail.invalid',
    '3195550142',
    '41 Mockingbird Lane',
    'Hollowbrook',
    'US',
    '10001',
  ])
  await conn.query(patient, [
    2,
    'patient-0002',
    'EHR-200',
    guid(2),
    'Olderson',
    'Ancient',
    'Olderson Ancient',
    '1920-03-15',
    'olderson@gmail.invalid',
    '3195550143',
    '2 Elm Street',
    'Hollowbrook',
    'US',
    '10201',
  ])
  await conn.query(patient, [
    3,
    'patient-0003',
    'EHR-300',
    guid(3),
    'Smalltown',
    'Resident',
    'Smalltown Resident',
    '1985-11-30',
    'smalltown@gmail.invalid',
    '3195550144',
    '3 Oak Road',
    'Hollowbrook',
    'US',
    '10299-1234',
  ])
}

async function seedMeasureAndNoise(conn: Connection): Promise<void> {
  await conn.query(
    'INSERT INTO `cdr_patient_measure` (`id`, `slug`, `org_id`, `patient_id`, `class_code`, `type_code`, `data`, `source_capture_id`) VALUES (1, ?, 2, 1, ?, ?, ?, 1)',
    [
      'measure-0001',
      'AUDI',
      'PTA ',
      JSON.stringify({
        ears: [{ earSide: 'left', tonePoints: [{ frequencyHz: 1000, levelDb: 20 }] }],
        device: { serialNumber: 'serial-SN-998877' },
        description: 'Zelda Quillfeather reported ringing',
        payload: { raw: 'oidc-client-secret-value' },
      }),
    ],
  )
  await conn.query(
    'INSERT INTO `audit_log` (`id`, `action`, `actor_org_id`, `details`, `ip_address`, `resource_type`, `resource_id`) VALUES (1, ?, 2, ?, ?, ?, 1)',
    ['read', '{}', '127.0.0.1', 'cdr_patient'],
  )
  await conn.query(
    'INSERT INTO `rate_limit_hit` (`limit_key`, `hits`, `expires_at`) VALUES (?, 1, ?)',
    ['ip:127.0.0.1', '2030-01-01 00:00:00.000'],
  )
  await conn.query('INSERT INTO `express_session` (`sid`, `data`, `expires_at`) VALUES (?, ?, ?)', [
    'sid-1',
    '{}',
    '2030-01-01 00:00:00.000',
  ])
}

const CONSENT_HASH = 'c'.repeat(64)

async function seedConsent(conn: Connection): Promise<void> {
  await conn.query(
    'INSERT INTO `workflow_definition` (`id`, `slug`, `version`, `title`, `schema`, `owner_org_id`) VALUES (1, ?, 1, ?, ?, 2)',
    ['wf-def-consent-0001', 'Consent fixture', '{}'],
  )
  await conn.query(
    'INSERT INTO `workflow_assignment` (`id`, `slug`, `owner_org_id`, `created_by_user_id`, `created_in_org_id`, `recipient_name`, `expires_at`) VALUES (1, ?, 2, 2, 2, ?, ?)',
    ['wf-asg-consent-0001', 'Fixture Person', '2030-01-01 00:00:00.000'],
  )
  await conn.query(
    'INSERT INTO `workflow_assignment_item` (`id`, `workflow_assignment_id`, `workflow_definition_id`, `definition_version`) VALUES (1, 1, 1, 1)',
  )
  await conn.query(
    'INSERT INTO `workflow_response` (`id`, `workflow_assignment_item_id`, `answers`) VALUES (1, 1, ?)',
    ['{}'],
  )
  await conn.query(
    'INSERT INTO `consent_document` (`id`, `slug`, `org_id`, `document_key`, `consent_type`, `draft_title`, `draft_summary`, `draft_body`, `draft_updated_by_user_id`) VALUES (1, ?, 2, ?, ?, ?, ?, ?, 2)',
    [
      'consent-doc-0001',
      'notice',
      'informational',
      'Draft notice title',
      'Draft summary text',
      'Draft body text',
    ],
  )
  await conn.query(
    'INSERT INTO `consent_approval` (`id`, `consent_document_id`, `content_hash`, `approver_user_id`, `created_at`) VALUES (1, 1, ?, 1, ?)',
    [CONSENT_HASH, '2024-06-01 10:00:00.000'],
  )
  await conn.query(
    'INSERT INTO `consent_document_version` (`id`, `consent_document_id`, `version_number`, `document_key`, `consent_type`, `title`, `summary`, `body`, `content_hash`, `approval_id`, `author_user_id`, `published_at`) VALUES (1, 1, 1, ?, ?, ?, ?, ?, ?, 1, 2, ?)',
    [
      'notice',
      'informational',
      'Notice of privacy practices',
      'A short published summary.',
      'The published consent body stays in the pack.',
      CONSENT_HASH,
      '2024-06-02 11:00:00.000',
    ],
  )
  await conn.query(
    'INSERT INTO `consent_served` (`id`, `workflow_response_id`, `question_id`, `consent_document_version_id`, `content_hash`, `served_at`) VALUES (1, 1, ?, 1, ?, ?)',
    ['q-notice', CONSENT_HASH, '2024-06-15 08:30:00.000'],
  )
  await conn.query(
    'INSERT INTO `consent_decision` (`id`, `workflow_response_id`, `question_id`, `consent_document_version_id`, `content_hash`, `decision`, `withdrawable`, `ip`, `user_agent`, `created_at`) VALUES (1, 1, ?, 1, ?, ?, 1, ?, ?, ?)',
    [
      'q-notice',
      CONSENT_HASH,
      'agree',
      '203.0.113.10',
      'ConsentFixtureAgent/1.0',
      '2024-06-15 08:31:00.000',
    ],
  )
  await conn.query(
    'INSERT INTO `consent_withdrawal` (`id`, `consent_decision_id`, `actor_user_id`, `created_at`) VALUES (1, 1, 2, ?)',
    ['2024-06-16 09:00:00.000'],
  )
}
