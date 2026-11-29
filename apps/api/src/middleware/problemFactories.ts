import type { Response } from 'express'
import { PROBLEM_TYPES, sendProblem } from './problemJson'

/**
 * DRY `sendProblem` presets for common controller responses (no behavior change).
 */
export const problems = {
  orgNotFound: (res: Response): void => {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
  },
  duplicateEmail: (res: Response): void => {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Duplicate email',
      'A user with this email already exists.',
    )
  },
  domainNotAllowed: (res: Response): void => {
    sendProblem(
      res,
      422,
      PROBLEM_TYPES.domainNotAllowed,
      'Domain not allowed',
      'The email domain is not registered as an active auth domain for this organization.',
    )
  },
  relationshipExists: (res: Response): void => {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Relationship already exists',
      'A relationship with the same source, target, and context already exists.',
    )
  },
  invalidRole: (res: Response): void => {
    sendProblem(
      res,
      422,
      PROBLEM_TYPES.invalidRole,
      'Invalid role',
      'The provider flag is only valid for practice and practice-group organizations.',
    )
  },
  practiceAlreadyHasPortfolioParent: (res: Response): void => {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Practice already in a portfolio',
      'This practice already has an active portfolio relationship with another network. Remove or end the existing portfolio relationship before assigning a new one.',
    )
  },
  cdrOrgNotEligible: (res: Response): void => {
    sendProblem(
      res,
      422,
      PROBLEM_TYPES.cdrOrgNotEligible,
      'Organization cannot store clinical data',
      'Clinical data may only be stored for Audiology Practice and ENT Practice organizations.',
    )
  },
  holdingCycle: (res: Response): void => {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.holdingCycle,
      'Holding relationship would create a cycle',
      'Adding this holding relationship would create a circular chain in the network hierarchy. A network cannot hold a network that already holds it (directly or indirectly).',
    )
  },
  operatingUnitScopeRequired: (res: Response): void => {
    sendProblem(
      res,
      403,
      PROBLEM_TYPES.operatingUnitScopeRequired,
      'Operating unit access required',
      'Non-clinical access requires an operating-unit or practice-wide grant.',
    )
  },
} as const
