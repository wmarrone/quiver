import type { Connection } from 'mysql2/promise'
import { resetAndSeed } from './realSchemaSeed.js'

/**
 * The QVR-256 golden database. Starts from the shared synthetic seed, then adds the edge rows
 * the performance slices rewrite: a second slug owner, a dangling copy slug, date and ZIP edges,
 * and a second foreign key on the patient measure.
 */
export async function goldenSeed(conn: Connection): Promise<void> {
  // UTC plus a fixed session clock, so default and ON UPDATE timestamps do not follow the
  // machine's zone. CI is UTC. A laptop on another zone has to match it.
  await conn.query("SET time_zone = '+00:00'")
  await conn.query('SET TIMESTAMP = 1793188800')
  await resetAndSeed(conn)
  // resetAndSeed keeps this table, and the run permutes its ids. Start every seed from the same rows.
  await conn.query('TRUNCATE TABLE `feature_default`')
  await conn.query(
    'INSERT INTO `feature_default` (`org_type`, `role_key`, `feature_key`, `enabled`) VALUES (0, ?, ?, 1), (1, ?, ?, 1), (1, ?, ?, 0), (2, ?, ?, 1), (3, ?, ?, 1), (3, ?, ?, 0)',
    [
      'org_admin',
      'feature.alpha',
      'org_user',
      'feature.alpha',
      'org_user',
      'feature.beta',
      'org_admin',
      'feature.gamma',
      'practice_manager',
      'feature.alpha',
      'practice_provider',
      'feature.delta',
    ],
  )
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  await conn.query('INSERT INTO `org` (`id`, `slug`, `name`, `type`) VALUES (3, ?, ?, 1)', [
    'real-clinic-0003',
    'Second Clinic Audiology',
  ])
  await conn.query(
    'INSERT INTO `cdr_patient` (`id`, `slug`, `org_id`, `source_capture_id`, `ehr_id`, `noah_patient_guid`, `given_name`, `family_name`, `display_full_name`, `date_of_birth`, `email`, `phone`, `address_line1`, `city`, `country`, `postal_code`) VALUES (4, ?, 2, 1, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?), (5, ?, 2, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?), (6, ?, 2, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)',
    [
      'patient-0004',
      'EHR-400',
      '00000000-0000-4000-8000-000000000004',
      'Nullborn',
      'Undated',
      'Nullborn Undated',
      'nullborn@gmail.invalid',
      '3195550190',
      '4 Pine Street',
      'Hollowbrook',
      'US',
      '12',
      'patient-0005',
      'EHR-500',
      '00000000-0000-4000-8000-000000000005',
      'Ninedigit',
      'Zipper',
      'Ninedigit Zipper',
      '1910-01-02',
      'ninedigit@gmail.invalid',
      '3195550191',
      '5 Pine Street',
      'Hollowbrook',
      'US',
      '10299-1234',
      'patient-0006',
      'EHR-600',
      '00000000-0000-4000-8000-000000000006',
      'Abroad',
      'Visitor',
      'Abroad Visitor',
      '1988-04-04',
      'abroad@gmail.invalid',
      '3195550192',
      '6 Pine Street',
      'Hollowbrook',
      '10001',
    ],
  )
  await seedGeneralizeEdges(conn)
  await seedMeasures(conn)
  await seedRefundReasons(conn)
  await seedAudit(conn)
  await seedDocuments(conn)
  await conn.query('SET sql_mode = ?', [''])
  await conn.query('UPDATE `cdr_patient` SET `date_of_birth` = ? WHERE `id` = 4', ['0000-00-00'])
  await conn.query("SET sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'")
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
  await conn.query('SET TIMESTAMP = DEFAULT')
}

const measure =
  'INSERT INTO `cdr_patient_measure` (`id`, `slug`, `org_id`, `patient_id`, `class_code`, `type_code`, `data`, `source_capture_id`) VALUES (?, ?, 2, ?, ?, ?, ?, 1)'

/** Common and rare class and type codes, a key the map does not list, and a second foreign key shape. */
async function seedMeasures(conn: Connection): Promise<void> {
  for (let n = 2; n <= 7; n += 1) {
    const data = {
      ears: [{ earSide: 'right', tonePoints: [{ frequencyHz: 500 * n, levelDb: 10 + n }] }],
      device: { serialNumber: `serial-SN-00${n}` },
    }
    await conn.query(measure, [
      n,
      `measure-000${n}`,
      ((n - 1) % 6) + 1,
      'AUDI',
      'PTA ',
      JSON.stringify(data),
    ])
  }
  await conn.query(measure, [
    8,
    'measure-0008',
    2,
    'AUDI',
    'RARE',
    JSON.stringify({
      ears: [],
      unlistedKey: { nested: 'x' },
      description: 'Olderson Ancient note',
    }),
  ])
}

type EdgePatient = { dob: string | null; country: string | null; zip: string | null }

/**
 * Date of birth and ZIP edges: unreadable dates, the 90-year boundary, short and padded ZIPs,
 * non-ASCII spaces and digits, and country spellings. Written with a relaxed session so MySQL
 * keeps the zero and partial-zero dates the run has to quarantine.
 */
const EDGE_PATIENTS: readonly EdgePatient[] = [
  { dob: '0000-00-00', country: 'US', zip: '10001' },
  { dob: '2020-00-10', country: 'USA', zip: '10001-0001' },
  { dob: '2020-10-00', country: ' usa ', zip: '100010001' },
  { dob: '2020-02-31', country: 'United States', zip: '  10001  ' },
  { dob: '0050-06-15', country: 'united states', zip: '10001\u00a0' },
  { dob: '1936-10-05', country: 'Canada', zip: '10001' },
  { dob: '1936-11-15', country: '', zip: '10001' },
  { dob: '1935-12-31', country: 'U.S.', zip: '1000' },
  { dob: '1000-01-01', country: 'unİted states', zip: '' },
  { dob: '2026-10-28', country: 'us\u00a0', zip: '٣٤٥٦٧' },
  { dob: '2000-02-29', country: 'US', zip: '99999' },
  { dob: null, country: 'US', zip: '1000a' },
  { dob: '1990-07-04', country: 'US', zip: '60601\n' },
  { dob: '1990-07-05', country: 'US', zip: '00000' },
]

async function seedGeneralizeEdges(conn: Connection): Promise<void> {
  await conn.query("SET sql_mode = 'ALLOW_INVALID_DATES,NO_ENGINE_SUBSTITUTION'")
  let id = 20
  for (const patient of EDGE_PATIENTS) {
    await conn.query(
      'INSERT INTO `cdr_patient` (`id`, `slug`, `org_id`, `source_capture_id`, `ehr_id`, `noah_patient_guid`, `given_name`, `family_name`, `display_full_name`, `date_of_birth`, `email`, `phone`, `address_line1`, `city`, `country`, `postal_code`) VALUES (?, ?, 2, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        id,
        `patient-edge-${id}`,
        `EHR-E${id}`,
        `00000000-0000-4000-8000-0000000001${id}`,
        'Edgecase',
        `Patient${id}`,
        `Edgecase Patient${id}`,
        patient.dob,
        `edge${id}@gmail.invalid`,
        `31955502${id}`,
        `${id} Edge Street`,
        'Hollowbrook',
        patient.country,
        patient.zip,
      ],
    )
    id += 1
  }
  await conn.query("SET sql_mode = 'STRICT_TRANS_TABLES,NO_ENGINE_SUBSTITUTION'")
}

/**
 * Refund reasons for the minimum-count guard: a value that is common, a case variant of it, values
 * that differ only by a trailing space, the empty string, NULL, and an accented pair. The column
 * is case-insensitive and pads, so only an exact comparison keeps these apart.
 */
async function seedRefundReasons(conn: Connection): Promise<void> {
  const reasons: Array<string | null> = [
    'Duplicate charge',
    'Duplicate charge',
    'Duplicate charge',
    'Duplicate charge',
    'Duplicate charge',
    'duplicate charge',
    'x',
    'x ',
    '',
    null,
    'cafe',
    'café',
  ]
  let id = 100
  for (const reason of reasons) {
    await conn.query(
      'INSERT INTO `cdr_payment` (`id`, `slug`, `org_id`, `patient_id`, `source_capture_id`, `refund_reason`) VALUES (?, ?, 2, 2, 1, ?)',
      [id, `payment-golden-${id}`, reason],
    )
    id += 1
  }
}

/** Audit rows for each resource rule: map, zero, keep, lookup, unlisted type, and a dangling id. */
async function seedAudit(conn: Connection): Promise<void> {
  const audit =
    'INSERT INTO `audit_log` (`id`, `action`, `actor_org_id`, `details`, `ip_address`, `resource_type`, `resource_id`) VALUES (?, ?, 2, ?, ?, ?, ?)'
  const rows: Array<[number, string, string, number]> = [
    [2, 'update', 'cdr_patient', 2],
    [3, 'list', 'cdr_patient', 0],
    [4, 'read', 'platform_setting', 7],
    [5, 'authorize', 'authorization', 2],
    [6, 'read', 'financial_dashboard_worklist', 2],
    [7, 'cdr_visit.list', 'cdr_visit', 3],
    [8, 'read', 'widget_unlisted', 77],
    [9, 'read', 'widget_unlisted', 78],
    [10, 'read', 'cdr_patient', 3],
    [11, 'read', 'org', 2],
  ]
  for (const [id, action, type, resource] of rows) {
    await conn.query(audit, [id, action, '{}', '127.0.0.1', type, resource])
  }
}

/** Polymorphic host ids on documents that point at the org domain. */
async function seedDocuments(conn: Connection): Promise<void> {
  const doc =
    'INSERT INTO `document` (`id`, `slug`, `org_id`, `host_type`, `host_id`, `document_type`, `title`, `file_name`, `content_type`, `storage_key`, `status`) VALUES (?, ?, ?, 1, ?, 1, ?, ?, ?, ?, 2)'
  await conn.query(doc, [
    10,
    'doc-golden-0010',
    2,
    2,
    'Floor plan',
    'plan.pdf',
    'application/pdf',
    'org/2/golden/plan.pdf',
  ])
  await conn.query(doc, [
    11,
    'doc-golden-0011',
    3,
    3,
    'Lease',
    'lease2.pdf',
    'application/pdf',
    'org/3/golden/lease.pdf',
  ])
}
