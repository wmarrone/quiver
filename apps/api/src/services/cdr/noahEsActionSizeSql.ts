/**
 * Selects that measure a stored NOAH ES action inside MySQL, so the review page
 * can decide whether an action is over a cap before it loads the payload.
 * The key spellings match `legacyXml` and `stringField` in `noahEsActionDisplay`.
 * Database column names, query alias `cap`.
 */
const LEGACY_XML_PATHS = ['data', 'Data'].flatMap((data) =>
  ['legacyData', 'LegacyData'].flatMap((legacy) =>
    ['base64EncodedData', 'Base64EncodedData'].map((field) => `$.${data}.${legacy}.${field}`),
  ),
)

function firstString(paths: readonly string[]): string {
  return `COALESCE(${paths
    .map((path) => `JSON_UNQUOTE(JSON_EXTRACT(cap.raw_payload, '${path}'))`)
    .join(', ')})`
}

/** Characters in the encoded public XML. NULL when the payload has none. */
export const ENCODED_PUBLIC_XML_CHARS_SQL = `CHAR_LENGTH(${firstString(LEGACY_XML_PATHS)})`

export const ACTION_DESCRIPTION_SQL = firstString(['$.description', '$.Description'])

export const ACTION_DATE_SQL = firstString(['$.actionDate', '$.ActionDate'])
