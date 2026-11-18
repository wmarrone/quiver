import { audgReferenceTableSchema, type AudgReferenceTable } from '../../referenceTable'

/**
 * Invented stub table for unit and integration tests ONLY.
 * Offsets are whole numbers with repeated digits at two frequencies only.
 * They are not, and do not resemble, any published ANSI S3.6 or ISO 389-7 value.
 * Never import this file from production code (enforced by QVR-75-AC24).
 */
export const STUB_AUDG_REFERENCE_TABLE: AudgReferenceTable = audgReferenceTableSchema.parse({
  tableId: 'stub_not_a_standard',
  tableVersion: '0.0.0-stub',
  sections: [
    {
      edition: 'ansi_s3_6_2025',
      transducer: 'headphone',
      keyedBy: 'frequency_and_earphone_model',
      rows: [
        { frequencyHz: 1000, earphoneModel: 'stub-earphone-a', offsetDb: -11 },
        { frequencyHz: 4000, earphoneModel: 'stub-earphone-a', offsetDb: -22 },
      ],
    },
    {
      edition: 'ansi_s3_6_2025',
      transducer: 'insert',
      keyedBy: 'frequency',
      rows: [
        { frequencyHz: 1000, offsetDb: -33 },
        { frequencyHz: 4000, offsetDb: -44 },
      ],
    },
    {
      edition: 'iso_389_7_2019',
      transducer: 'sound_field',
      keyedBy: 'frequency',
      rows: [
        { frequencyHz: 1000, offsetDb: -55 },
        { frequencyHz: 4000, offsetDb: -66 },
      ],
    },
  ],
})
