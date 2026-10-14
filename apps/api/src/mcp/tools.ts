import { getPracticeInputSchema, listPracticesInputSchema } from '@quiver/types'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from './getPracticeTool'
import { executeListPractices, LIST_PRACTICES_DESCRIPTION } from './listPracticesTool'
import { type McpTool } from './mcpToolContract'

export {
  CROSS_ORG_DENIED_TOOL_BODY,
  INTERNAL_TOOL_BODY,
  type McpTool,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'

const getPracticeTool: McpTool = {
  name: 'get_practice',
  description: GET_PRACTICE_DESCRIPTION,
  failureMessage: 'The practice read did not finish.',
  inputSchema: getPracticeInputSchema,
  execute: executeGetPractice,
}

const listPracticesTool: McpTool = {
  name: 'list_practices',
  description: LIST_PRACTICES_DESCRIPTION,
  failureMessage: 'The practice list did not finish.',
  inputSchema: listPracticesInputSchema,
  execute: executeListPractices,
}

export const MCP_TOOLS: readonly McpTool[] = [getPracticeTool, listPracticesTool]

export function findMcpTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name)
}
