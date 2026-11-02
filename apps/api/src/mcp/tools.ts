import {
  getDefinitionInputSchema,
  getIwmsRecordInputSchema,
  getPracticeInputSchema,
  listDefinitionsInputSchema,
  listIwmsRecordsInputSchema,
  listPracticesInputSchema,
} from '@quiver/types'
import { executeGetDefinition, GET_DEFINITION_DESCRIPTION } from './getDefinitionTool'
import { executeGetIwmsRecord, GET_IWMS_RECORD_DESCRIPTION } from './getIwmsRecordTool'
import { executeGetPractice, GET_PRACTICE_DESCRIPTION } from './getPracticeTool'
import { executeListDefinitions, LIST_DEFINITIONS_DESCRIPTION } from './listDefinitionsTool'
import { executeListIwmsRecords, LIST_IWMS_RECORDS_DESCRIPTION } from './listIwmsRecordsTool'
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

const listIwmsRecordsTool: McpTool = {
  name: 'list_iwms_records',
  description: LIST_IWMS_RECORDS_DESCRIPTION,
  failureMessage: 'The IWMS list did not finish.',
  inputSchema: listIwmsRecordsInputSchema,
  execute: executeListIwmsRecords,
}

const getIwmsRecordTool: McpTool = {
  name: 'get_iwms_record',
  description: GET_IWMS_RECORD_DESCRIPTION,
  failureMessage: 'The IWMS read did not finish.',
  inputSchema: getIwmsRecordInputSchema,
  execute: executeGetIwmsRecord,
}

export const MCP_TOOLS: readonly McpTool[] = [
  getPracticeTool,
  listPracticesTool,
  listDefinitionsTool,
  getDefinitionTool,
  listIwmsRecordsTool,
  getIwmsRecordTool,
]

export function findMcpTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name)
}
