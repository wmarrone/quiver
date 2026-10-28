import {
  getDefinitionInputSchema,
  getPracticeInputSchema,
  listDefinitionsInputSchema,
  listPracticesInputSchema,
} from '@quiver/types'
import { executeGetDefinition, GET_DEFINITION_DESCRIPTION } from './getDefinitionTool'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from './getPracticeTool'
import { executeListDefinitions, LIST_DEFINITIONS_DESCRIPTION } from './listDefinitionsTool'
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

const listDefinitionsTool: McpTool = {
  name: 'list_definitions',
  description: LIST_DEFINITIONS_DESCRIPTION,
  failureMessage: 'The definitions list did not finish.',
  inputSchema: listDefinitionsInputSchema,
  execute: executeListDefinitions,
}

const getDefinitionTool: McpTool = {
  name: 'get_definition',
  description: GET_DEFINITION_DESCRIPTION,
  failureMessage: 'The definition read did not finish.',
  inputSchema: getDefinitionInputSchema,
  execute: executeGetDefinition,
}

export const MCP_TOOLS: readonly McpTool[] = [
  getPracticeTool,
  listPracticesTool,
  listDefinitionsTool,
  getDefinitionTool,
]

export function findMcpTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name)
}
