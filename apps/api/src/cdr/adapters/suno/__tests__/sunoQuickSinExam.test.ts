import { describe, expect, it } from 'vitest'
import {
  extractQuickSinFromParsedXml,
  parseQuickSinExamField,
  quickSinSnrLossToDb,
} from '../sunoQuickSinExam'

const SAMPLE_QUICKSIN_XML = `<?xml version="1.0" encoding="utf-8"?>
<QuickSIN xmlns="http://schemas.datacontract.org/2004/07/MA1.Common.Audiology.Exams">
  <Traces>
    <QuickSIN_Trace>
      <Parameters>
        <List>List 01</List>
        <Material>Standard</Material>
      </Parameters>
      <Points>
        <QuickSIN_Point>
          <SNRloss>145</SNRloss>
        </QuickSIN_Point>
      </Points>
    </QuickSIN_Trace>
    <QuickSIN_Trace>
      <Parameters>
        <List>List 02</List>
        <Material>Standard</Material>
      </Parameters>
      <Points>
        <QuickSIN_Point>
          <SNRloss>85</SNRloss>
        </QuickSIN_Point>
      </Points>
    </QuickSIN_Trace>
  </Traces>
</QuickSIN>`

describe('quickSinSnrLossToDb', () => {
  it('leaves typical dB values unchanged', () => {
    expect(quickSinSnrLossToDb(8)).toBe(8)
    expect(quickSinSnrLossToDb(6)).toBe(6)
  })

  it('scales tenths-of-dB NOAH values', () => {
    expect(quickSinSnrLossToDb(145)).toBe(14.5)
    expect(quickSinSnrLossToDb(85)).toBe(8.5)
  })
})

describe('parseQuickSinExamField', () => {
  it('extracts list SNR loss from base64 Exam XML', () => {
    const exam = Buffer.from(SAMPLE_QUICKSIN_XML, 'utf8').toString('base64')
    const result = parseQuickSinExamField(exam)
    expect(result?.lists).toHaveLength(2)
    expect(result?.lists[0]).toEqual({ listNumber: 1, snrLossDb: 14.5 })
    expect(result?.lists[1]).toEqual({ listNumber: 2, snrLossDb: 8.5 })
    expect(result?.material).toBe('Standard')
  })
})

describe('extractQuickSinFromParsedXml', () => {
  it('reads QuickSIN_Trace arrays from parsed XML JSON', () => {
    const parsed = {
      QuickSIN: {
        Traces: {
          QuickSIN_Trace: [
            {
              Parameters: { List: 'List 01', Material: 'Standard' },
              Points: { QuickSIN_Point: { SNRloss: '10' } },
            },
          ],
        },
      },
    }
    const result = extractQuickSinFromParsedXml(parsed)
    expect(result?.lists).toEqual([{ listNumber: 1, snrLossDb: 10 }])
  })
})
