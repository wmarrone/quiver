/** Fixed row-label width — fits "Normalized weight" / "Frequency weight". */
export const BULLSEYE_ROW_LABEL_COL_WIDTH = '8.5rem'

/** Fixed L/R data column width (matches input fields). */
export const BULLSEYE_EAR_COL_WIDTH = '4rem'

/** Narrow column for rotated Right / Left row headings. */
export const BULLSEYE_EAR_HEADING_COL_WIDTH = '2.25rem'

export const BULLSEYE_ALIGNED_TABLE_CLASS = 'table-fixed w-max min-w-full'

type BullseyeFrequencyColGroupProps = {
  frequencies: readonly number[]
}

export function BullseyeFrequencyColGroup({ frequencies }: BullseyeFrequencyColGroupProps) {
  return (
    <colgroup>
      <col style={{ width: BULLSEYE_ROW_LABEL_COL_WIDTH }} />
      {frequencies.flatMap((freq) => [
        <col key={`${freq}-l`} style={{ width: BULLSEYE_EAR_COL_WIDTH }} />,
        <col key={`${freq}-r`} style={{ width: BULLSEYE_EAR_COL_WIDTH }} />,
      ])}
    </colgroup>
  )
}

/** Ear heading + metric label + one column per frequency. */
export function BullseyeStackedEarColGroup({ frequencies }: BullseyeFrequencyColGroupProps) {
  return (
    <colgroup>
      <col style={{ width: BULLSEYE_EAR_HEADING_COL_WIDTH }} />
      <col style={{ width: BULLSEYE_ROW_LABEL_COL_WIDTH }} />
      {frequencies.map((freq) => (
        <col key={freq} style={{ width: BULLSEYE_EAR_COL_WIDTH }} />
      ))}
    </colgroup>
  )
}
