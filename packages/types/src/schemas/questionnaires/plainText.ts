const FORMULA_LEAD = /^[ \t\r\n]*[=+\-@]/

/**
 * Neutralize a spreadsheet formula after NFKC, then quote when the cell needs it.
 * No route or screen calls this. The first questionnaire CSV export must.
 */
export function questionnaireCsvCell(value: string): string {
  let cell = value.normalize('NFKC')
  if (FORMULA_LEAD.test(cell)) cell = `'${cell}`
  if (/[",\n\r]/.test(cell)) cell = `"${cell.replaceAll('"', '""')}"`
  return cell
}
