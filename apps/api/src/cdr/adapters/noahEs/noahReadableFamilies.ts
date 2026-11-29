import type { NoahReadableFamilyId } from '@quiver/types'

/** A recorded element and the aliases it is recorded under. Exact, case-sensitive names. */
export type NoahReadableElementSpec = { id: string; names: readonly string[] }

export type NoahReadableFamilySection =
  /** One labeled value per element, read from the first element at `at`. */
  | { kind: 'fields'; at: readonly string[]; fields: readonly NoahReadableElementSpec[] }
  /** One row per `rowName` element at `at`, whether it occurs once or repeats. */
  | {
      kind: 'table'
      at: readonly string[]
      rowName: string
      /** Read from the element that holds the rows, such as the ear side of a test. */
      contextColumns?: readonly NoahReadableElementSpec[]
      columns: readonly NoahReadableElementSpec[]
      maxRows?: number
    }

/**
 * A family view is data, not code. It names recorded elements only; every
 * label comes from `noahRecordTreeLabels.ts`, and the title from the type name.
 */
export type NoahReadableFamilyDescriptor = {
  id: NoahReadableFamilyId
  /** Exact recorded root names. */
  roots: readonly string[]
  sections: readonly NoahReadableFamilySection[]
}

const EAR_SIDE: NoahReadableElementSpec = { id: 'ear_side', names: ['EarSide'] }

/**
 * Admittance (15, 16). Roots and elements are the ones the Suno tympanometry
 * projector reads. The tympanogram measured values stay counted, not shown.
 */
// TODO(Q-F5): Flo names the tympanogram measured values and reviews these labels.
const ADMITTANCE: NoahReadableFamilyDescriptor = {
  id: 'admittance',
  roots: ['AcousticImpedanceCompleteMeasurement', 'HIMSAAdmittanceStandard', 'AdmittanceStandard'],
  sections: [
    { kind: 'table', at: [], rowName: 'TympanogramTest', columns: [EAR_SIDE] },
    {
      kind: 'table',
      at: ['TympanogramTest'],
      rowName: 'Reflex',
      contextColumns: [EAR_SIDE],
      columns: [
        { id: 'frequency', names: ['StimulusFrequency', 'Frequency'] },
        { id: 'level', names: ['StimulusLevel', 'Level'] },
        { id: 'present', names: ['ReflexPresent', 'Present'] },
      ],
    },
  ],
}

/**
 * Hearing instrument selection (129, 130). The elements the Suno device
 * enrichment reads. A serial number is an identifier and is PHI behind the gate.
 */
const HEARING_INSTRUMENT_SELECTION: NoahReadableFamilyDescriptor = {
  id: 'hearing_instrument_selection',
  roots: ['HearingInstrumentSelection'],
  sections: [
    {
      kind: 'fields',
      at: [],
      fields: [
        { id: 'instrument_type', names: ['InstrumentTypeName'] },
        { id: 'serial_number', names: ['SerialNumber'] },
      ],
    },
  ],
}

/**
 * Hearing instrument fitting (131, 132). The elements the Suno device
 * enrichment reads, plus the two NOAH attributes on the fitting element.
 * `PrivateFittingData` is classified Encrypted by the record forest and
 * becomes the notice; it is never decoded.
 */
// TODO(Q-F5): gains and targets wait for Flo's element names.
const HEARING_INSTRUMENT_FITTING: NoahReadableFamilyDescriptor = {
  id: 'hearing_instrument_fitting',
  roots: ['HearingInstrumentFitting'],
  sections: [
    {
      kind: 'fields',
      at: [],
      fields: [
        { id: 'product_name', names: ['ProductName'] },
        { id: 'instrument_type', names: ['InstrumentTypeName'] },
        { id: 'side', names: ['Side'] },
        { id: 'validated_by_noah', names: ['@ValidatedByNOAH'] },
        { id: 'converted_from_data_standard', names: ['@ConvertedFromDataStandard'] },
      ],
    },
  ],
}

export const NOAH_READABLE_FAMILIES: Readonly<
  Record<NoahReadableFamilyId, NoahReadableFamilyDescriptor>
> = {
  admittance: ADMITTANCE,
  hearing_instrument_selection: HEARING_INSTRUMENT_SELECTION,
  hearing_instrument_fitting: HEARING_INSTRUMENT_FITTING,
}
