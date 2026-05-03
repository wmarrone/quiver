export const ROLE_CODES = ['provider', 'tech', 'office_manager'] as const

export type RoleCode = (typeof ROLE_CODES)[number]

export type RoleCompensation = {
  annualSalary: number
  commissionPct: number
}

export const ROLE_META: Record<
  RoleCode,
  { label: string; subCategoryLabel: string; salaryLabel: string; commissionLabel: string }
> = {
  provider: {
    label: 'Provider',
    subCategoryLabel: 'Provider',
    salaryLabel: 'Salary',
    commissionLabel: 'Commission',
  },
  tech: {
    label: 'Tech',
    subCategoryLabel: 'Tech',
    salaryLabel: 'Salary',
    commissionLabel: 'Commissions',
  },
  office_manager: {
    label: 'Office Manager',
    subCategoryLabel: 'Office Manager',
    salaryLabel: 'Salary',
    commissionLabel: 'Commissions',
  },
}
