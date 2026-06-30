import type { DataSource } from 'typeorm'
import { CdrPatient } from '../../entities/CdrPatient'
import { phoneLastFour } from './tokenUtils'

export type KnowledgeFactorInput = {
  dateOfBirth: string
  phoneLastFour: string
}

export async function verifyKnowledgeFactor(
  dataSource: DataSource,
  patientId: number,
  ownerOrgId: number,
  input: KnowledgeFactorInput,
): Promise<boolean> {
  const patient = await dataSource.getRepository(CdrPatient).findOne({
    where: { id: patientId, orgId: ownerOrgId },
  })
  if (patient == null) return false
  if (patient.dateOfBirth == null) return false
  const normalizedDob = patient.dateOfBirth.slice(0, 10)
  const inputDob = input.dateOfBirth.slice(0, 10)
  if (normalizedDob !== inputDob) return false
  const expectedLast4 = phoneLastFour(patient.phone)
  if (expectedLast4 == null) return false
  const provided = input.phoneLastFour.replace(/\D/g, '').slice(-4)
  return expectedLast4 === provided
}
