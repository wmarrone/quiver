/**
 * Clinician phrases already written in the clinical-measures page or the
 * audiogram legend. A recorded name that is not here stays unknown.
 */
export const NOAH_RECORD_TREE_LABELS: Readonly<Record<string, string>> = {
  HIMSAAudiometricStandard: 'Audiogram',
  ToneThresholdAudiogram: 'pure-tone thresholds',
  EarSide: 'Ear side',
  SpeechDiscriminationAudiogram: 'Speech discrimination',
  SpeechReceptionThresholdAudiogram: 'speech reception threshold',
  UncomfortableLevel: 'Tone UCL',
  MostComfortableLevel: 'Tone MCL',
  SpeechMostComfortableLevel: 'Speech MCL',
  SpeechUncomfortableLevel: 'Speech UCL',
  Weber: 'Weber',
  AdditionalMasking: 'additional masking',
  MaskingLevel: 'Masking',
  StimulusLevel: 'stimulus level',
  HIMSARemStandard: 'Real Ear Measurement',
  RealEarUnaidedResponse: 'unaided',
  RealEarAidedResponse: 'aided',
  RealEarOccludedResponse: 'occluded',
  RealEarInsertionResponse: 'insertion',
  AcousticImpedanceCompleteMeasurement: 'Impedance measurements',
  HIMSAAdmittanceStandard: 'Impedance measurements',
  AdmittanceStandard: 'Impedance measurements',
  TympanogramTest: 'tympanometry',
  Reflex: 'Reflex',
  StimulusFrequency: 'frequency',
  ReflexPresent: 'presence',
  HearingInstrumentFitting: 'Hearing Instrument Fitting',
  ProductName: 'product name',
  Side: 'side',
  '@ValidatedByNOAH': 'validated by NOAH',
  '@ConvertedFromDataStandard': 'converted from data standard',
  HearingInstrumentSelection: 'Hearing Instrument Selection',
  InstrumentTypeName: 'instrument type',
  SerialNumber: 'serial number',
  HIMSAJournalStandard: 'Journal Entry',
  Journal: 'Journal Entry',
}

export function clinicianLabel(recordedName: string): string | null {
  return NOAH_RECORD_TREE_LABELS[recordedName] ?? null
}
