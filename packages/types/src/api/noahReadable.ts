import type { NOAH_ES_DATA_TYPES, NOAH_ES_PATIENT_FIELDS } from '../noahEsGrantCatalog.js'

export type NoahEsPatientField = (typeof NOAH_ES_PATIENT_FIELDS)[number]

export type NoahEsDataType = (typeof NOAH_ES_DATA_TYPES)[number]
