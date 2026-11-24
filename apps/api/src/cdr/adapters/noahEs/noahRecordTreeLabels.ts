/**
 * Clinician phrases already written in the clinical-measures page or the
 * audiogram legend. A recorded name that is not here stays unmapped.
 */
export const NOAH_RECORD_TREE_LABELS: Readonly<Record<string, string>> = {
  HIMSAAudiometricStandard: 'Audiogram',
  ToneThresholdAudiogram: 'Pure-tone thresholds',
  EarSide: 'Ear side',
  AudMeasurementConditions: 'Measurement conditions',
  StimulusSignalOutput: 'Transducer',
  StimulusdBWeighting: 'Level unit',
  TonePoints: 'Tone point',
  TonePointStatus: 'Response',
  SpeechDiscriminationAudiogram: 'Speech discrimination',
  SpeechReceptionThresholdAudiogram: 'Speech reception threshold',
  UncomfortableLevel: 'Tone UCL',
  MostComfortableLevel: 'Tone MCL',
  SpeechMostComfortableLevel: 'Speech MCL',
  SpeechUncomfortableLevel: 'Speech UCL',
  Weber: 'Weber',
  WeberPoint: 'Weber point',
  AdditionalMasking: 'Additional masking',
  MaskingLevel: 'Masking',
  StimulusLevel: 'Stimulus level',
  ClinicNote: 'Clinic note',
  '@Version': 'Format version',
  HIMSARemStandard: 'Real ear measurement',
  RealEarUnaidedResponse: 'Unaided',
  RealEarAidedResponse: 'Aided',
  RealEarOccludedResponse: 'Occluded',
  RealEarInsertionResponse: 'Insertion',
  AcousticImpedanceCompleteMeasurement: 'Admittance',
  HIMSAAdmittanceStandard: 'Admittance',
  AdmittanceStandard: 'Admittance',
  TympanogramTest: 'Tympanometry',
  Reflex: 'Reflex',
  StimulusFrequency: 'Frequency',
  ReflexPresent: 'Presence',
  HearingInstrumentFitting: 'Hearing instrument fitting',
  ProductName: 'Product name',
  Side: 'Side',
  '@ValidatedByNOAH': 'Validated by NOAH',
  '@ConvertedFromDataStandard': 'Converted from data standard',
  HearingInstrumentSelection: 'Hearing instrument selection',
  InstrumentTypeName: 'Instrument type',
  SerialNumber: 'Serial number',
  HIMSAJournalStandard: 'Journal entry',
  Journal: 'Journal entry',
}

export function clinicianLabel(recordedName: string): string | null {
  return NOAH_RECORD_TREE_LABELS[recordedName] ?? null
}
