/** Decoded UTF-8 XML, checked before every XML parse. */
export const NOAH_ES_PARSE_CAP_BYTES = 4_194_304

/** Base64 character length, checked before every decode. Equals ceil(PARSE_CAP / 3) * 4. */
export const NOAH_ES_BASE64_CAP_CHARS = 5_592_408

/** Inflated output byte cap. */
export const NOAH_ES_INFLATE_OUTPUT_CAP_BYTES = 4_194_304

/** Abort when written output exceeds this multiple of the compressed length. */
export const NOAH_ES_INFLATE_RATIO_CAP = 200

/** One JSON string at capture, in UTF-8 bytes. */
export const NOAH_ES_CAPTURE_STRING_CAP_BYTES = 6_291_456

/** Whole stored raw capture, in UTF-8 bytes of the JSON text that would be bound. */
export const NOAH_ES_CAPTURE_TOTAL_CAP_BYTES = 16_777_216

/**
 * Public XML the review detail screen parses. Private-blob ingest still uses
 * the 4 MiB parse cap. A larger public document is shown as a stub.
 */
export const NOAH_ES_DISPLAY_PARSE_CAP_BYTES = 1_048_576

/** Nodes included in one records-tree response. */
export const MAX_LEAVES = 500

/** Leaf text included in one records-tree response, measured as JSON.stringify length. */
export const MAX_BYTES = 32 * 1024

/** Document depth. The top-level element is depth 1. */
export const MAX_DEPTH = 8

/** Decoded UTF-8 the review detail request may parse across every action. */
export const NOAH_ES_REVIEW_PARSE_BUDGET_BYTES = 4_194_304
