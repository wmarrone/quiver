import { describe, expect, it } from 'vitest'
import { mapExportTypeOfData, routeNoahClinicalDataType } from '../noahExportTypeMap'

describe('noahExportTypeMap', () => {
  it('maps export TypeOfData strings to Suno data types', () => {
    expect(mapExportTypeOfData('Audiogram')?.dataType).toBe(1)
    expect(mapExportTypeOfData('Real Ear Messurement')?.dataType).toBe(3)
    expect(mapExportTypeOfData('Impedance measurements')?.dataType).toBe(16)
    expect(mapExportTypeOfData('Journal Entry')).toBeNull()
  })

  it('routes export audiogram to AUDG measure', () => {
    const route = routeNoahClinicalDataType({ typeOfData: 'Audiogram' }, 'Test audiogram', {
      HIMSAAudiometricStandard: { '@Version': '500' },
    })
    expect(route.target).toBe('measure')
    expect(route.typeCode).toBe('AUDG')
  })

  it('routes fitting export to device target', () => {
    const route = routeNoahClinicalDataType({ typeOfData: 'Hearing Instrument Fitting' }, null, {
      HearingInstrumentFitting: { '@Version': '500' },
    })
    expect(route.target).toBe('device')
  })
})
