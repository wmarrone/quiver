/** Fixed rent-step refusals. Callers import these; they do not retype the sentences. */
export const RENT_STEP_TYPE_REFUSAL = "Remove the rent steps before changing this contract's type"

export const RENT_STEP_FREQUENCY_REFUSAL =
  "Remove the rent steps before changing this contract's billing frequency or amount"

export const RENT_STEP_ADD_REFUSAL =
  'Set the billing frequency to Monthly, Quarterly or Annual and enter a base rent greater than 0 before adding rent steps.'

export const RENT_STEP_DUPLICATE_DATE_REFUSAL =
  'Two active rent steps cannot share an effective date.'

export const RENT_STEP_CREATE_SLUG_REFUSAL = 'slug is not allowed when creating a rent step'

export const RENT_STEP_NOT_ON_CONTRACT_REFUSAL = 'That rent step does not belong to this contract.'

export const RENT_STEP_REFUSALS = [
  RENT_STEP_TYPE_REFUSAL,
  RENT_STEP_FREQUENCY_REFUSAL,
  RENT_STEP_ADD_REFUSAL,
  RENT_STEP_DUPLICATE_DATE_REFUSAL,
  RENT_STEP_CREATE_SLUG_REFUSAL,
  RENT_STEP_NOT_ON_CONTRACT_REFUSAL,
] as const
