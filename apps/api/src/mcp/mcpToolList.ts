import { z } from 'zod'
import type { McpTool } from './mcpToolContract'

/** One tool for `tools/list`. A schema that cannot be rendered is dropped. */
export function mcpToolListEntry(tool: McpTool): {
  name: string
  description: string
  inputSchema: Record<string, unknown>
} | null {
  try {
    return {
      name: tool.name,
      description: tool.description,
      inputSchema: z.toJSONSchema(tool.inputSchema, { io: 'input' }) as Record<string, unknown>,
    }
  } catch {
    console.error(JSON.stringify({ event: 'assistant_tool_schema_dropped', tool: tool.name }))
    return null
  }
}
