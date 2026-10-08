import { getPracticeInputSchema, listPracticesInputSchema } from '@quiver/types'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from './getPracticeTool'
import { executeListPractices, LIST_PRACTICES_DESCRIPTION } from './listPracticesTool'
import { type McpTool } from './mcpToolContract'

export {
  CROSS_ORG_DENIED_TOOL_BODY,
  type McpTool,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'

const getPracticeTool: McpTool = {
  name: 'get_practice',
  description: GET_PRACTICE_DESCRIPTION,
  inputSchema: getPracticeInputSchema,
  execute: async (ctx) => {
    const outcome = await executeGetPractice(ctx)
    if (outcome.status === 401) return { kind: 'unauthorized' }
    if (outcome.status === 400) return { kind: 'invalid', detail: outcome.detail }
    if (outcome.status === 403) return { kind: 'denied' }
    return { kind: 'ok', body: outcome.body, principal: outcome.principal }
  },
}

const listPracticesTool: McpTool = {
  name: 'list_practices',
  description: LIST_PRACTICES_DESCRIPTION,
  inputSchema: listPracticesInputSchema,
  execute: executeListPractices,
}

export const MCP_TOOLS: readonly McpTool[] = [getPracticeTool, listPracticesTool]

export function findMcpTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name)
}
