/** Budget for a JSON-RPC id so a normal id still fits under the list cap. */
export const TOOL_RESULT_SIZE_ID = '0'.repeat(64)

/**
 * Tool payload lives only in `structuredContent`. `content` is an empty array,
 * not a JSON copy of that payload.
 */
export function toolResult(id: string | number | null, body: unknown, isError: boolean) {
  return {
    jsonrpc: '2.0' as const,
    id,
    result: {
      content: [] as [],
      structuredContent: body,
      isError,
    },
  }
}

/** Serialized size of the JSON-RPC object `toolResult` returns, including escaping. */
export function serializedToolResultLength(body: unknown, isError = false): number {
  return JSON.stringify(toolResult(TOOL_RESULT_SIZE_ID, body, isError)).length
}
