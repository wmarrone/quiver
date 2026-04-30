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
  practiceAlreadyHasOwner: (res: Response): void => {
    sendProblem(
      res,
      409,
      PROBLEM_TYPES.conflict,
      'Practice already has an owner',
      'This practice already has an active owner relationship with another network. Remove or deactivate the existing owner relationship before assigning a new one.',
    )
  },
} as const
