import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { mcpToolListEntry } from '../mcpToolList'
import type { McpTool } from '../mcpToolContract'

function tool(inputSchema: z.ZodType): McpTool {
  return {
    name: 'broken_tool',
    description: 'Broken',
    failureMessage: 'failed',
    inputSchema,
    execute: async () => ({ kind: 'invalid', detail: 'no' }),
  }
}

describe('mcpToolListEntry', () => {
  it('drops a tool whose schema cannot be rendered', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const listed = mcpToolListEntry(tool(z.custom<string>()))
    expect(listed).toBeNull()
    expect(error).toHaveBeenCalledWith(
      JSON.stringify({ event: 'assistant_tool_schema_dropped', tool: 'broken_tool' }),
    )
    error.mockRestore()
  })
})
