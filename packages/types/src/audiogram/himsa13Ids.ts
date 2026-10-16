/**
 * HIMSA 1.3 record ids. Names and ids only: no paths, no XML, no expected defects.
 * QVR-61 imports this list. The four names below are the modules the pack calls
 * out. HIMSA05–HIMSA31 are placeholders until the licensed pack replaces them.
 */
export const HIMSA_13_RECORD_IDS = [
  { id: 'HIMSA01', name: 'Measure6.4.0' },
  { id: 'HIMSA02', name: 'OtometricsMeasure6.4.0' },
  { id: 'HIMSA03', name: 'Unity6.4.0' },
  { id: 'HIMSA04', name: 'INNOFORCE ENTstatistics 6.0' },
  { id: 'HIMSA05', name: 'synthetic-05' },
  { id: 'HIMSA06', name: 'synthetic-06' },
  { id: 'HIMSA07', name: 'synthetic-07' },
  { id: 'HIMSA08', name: 'synthetic-08' },
  { id: 'HIMSA09', name: 'synthetic-09' },
  { id: 'HIMSA10', name: 'synthetic-10' },
  { id: 'HIMSA11', name: 'synthetic-11' },
  { id: 'HIMSA12', name: 'synthetic-12' },
  { id: 'HIMSA13', name: 'synthetic-13' },
  { id: 'HIMSA14', name: 'synthetic-14' },
  { id: 'HIMSA15', name: 'synthetic-15' },
  { id: 'HIMSA16', name: 'synthetic-16' },
  { id: 'HIMSA17', name: 'synthetic-17' },
  { id: 'HIMSA18', name: 'synthetic-18' },
  { id: 'HIMSA19', name: 'synthetic-19' },
  { id: 'HIMSA20', name: 'synthetic-20' },
  { id: 'HIMSA21', name: 'synthetic-21' },
  { id: 'HIMSA22', name: 'synthetic-22' },
  { id: 'HIMSA23', name: 'synthetic-23' },
  { id: 'HIMSA24', name: 'synthetic-24' },
  { id: 'HIMSA25', name: 'synthetic-25' },
  { id: 'HIMSA26', name: 'synthetic-26' },
  { id: 'HIMSA27', name: 'synthetic-27' },
  { id: 'HIMSA28', name: 'synthetic-28' },
  { id: 'HIMSA29', name: 'synthetic-29' },
  { id: 'HIMSA30', name: 'synthetic-30' },
  { id: 'HIMSA31', name: 'synthetic-31' },
] as const

export type Himsa13RecordId = (typeof HIMSA_13_RECORD_IDS)[number]['id']
