import {
  getDefinitionInputSchema,
  getIwmsRecordInputSchema,
  getKpiScopeTreeInputSchema,
  getPracticeInputSchema,
  listDefinitionsInputSchema,
  listIwmsRecordsInputSchema,
  listPracticesInputSchema,
} from '@quiver/types'
import {
  createIwmsRecordInputSchema,
  updateIwmsRecordInputSchema,
  previewIwmsDeactivationInputSchema,
  deactivateIwmsRecordInputSchema,
} from './iwmsWriteCatalog'
import {
  executeGetDefinition,
  GET_DEFINITION_DESCRIPTION,
  GET_DEFINITION_REJECTED,
} from './getDefinitionTool'
import {
  CREATE_IWMS_RECORD_DESCRIPTION,
  executeCreateIwmsRecord,
  rejectCreateIwmsRecord,
} from './createIwmsRecordTool'
import {
  executeGetIwmsRecord,
  GET_IWMS_RECORD_DESCRIPTION,
  rejectGetIwmsRecord,
} from './getIwmsRecordTool'
import {
  executeGetPractice,
  GET_PRACTICE_DESCRIPTION,
  GET_PRACTICE_REJECTED,
} from './getPracticeTool'
import {
  executeListDefinitions,
  LIST_DEFINITIONS_DESCRIPTION,
  LIST_DEFINITIONS_REJECTED,
} from './listDefinitionsTool'
import { executeListIwmsRecords, LIST_IWMS_RECORDS_DESCRIPTION } from './listIwmsRecordsTool'
import {
  executeListMyOrgs,
  LIST_MY_ORGS_DESCRIPTION,
  LIST_MY_ORGS_REJECTED,
  listMyOrgsInputSchema,
} from './listMyOrgsTool'
import {
  executeListPractices,
  LIST_PRACTICES_DESCRIPTION,
  LIST_PRACTICES_REJECTED,
} from './listPracticesTool'
import {
  executeUpdateIwmsRecord,
  rejectUpdateIwmsRecord,
  UPDATE_IWMS_RECORD_DESCRIPTION,
} from './updateIwmsRecordTool'
import {
  DEACTIVATE_IWMS_RECORD_DESCRIPTION,
  executeDeactivateIwmsRecord,
  rejectDeactivateIwmsRecord,
} from './deactivateIwmsRecordTool'
import {
  executePreviewIwmsDeactivation,
  PREVIEW_IWMS_DEACTIVATION_DESCRIPTION,
  rejectPreviewIwmsDeactivation,
} from './previewIwmsDeactivationTool'
import { IWMS_INPUT_REJECTED } from './iwmsReadTool'
import {
  CONFIRM_DOCUMENT_DESCRIPTION,
  confirmDocumentInputSchema,
  executeConfirmDocument,
  rejectConfirmDocument,
} from './confirmDocumentTool'
import {
  executeGetDocumentDownloadUrl,
  GET_DOCUMENT_DOWNLOAD_URL_DESCRIPTION,
  getDocumentDownloadUrlInputSchema,
} from './getDocumentDownloadUrlTool'
import {
  executeGetKpiHistory,
  GET_KPI_HISTORY_DESCRIPTION,
  GET_KPI_HISTORY_REJECTED,
  getKpiHistoryToolInputSchema,
} from './getKpiHistoryTool'
import {
  executeGetKpiScopeTree,
  GET_KPI_SCOPE_TREE_DESCRIPTION,
  GET_KPI_SCOPE_TREE_REJECTED,
} from './getKpiScopeTreeTool'
import { type McpTool } from './mcpToolContract'

export {
  ACTIVE_ORG_UNAVAILABLE_TOOL_BODY,
  CROSS_ORG_DENIED_TOOL_BODY,
  INTERNAL_TOOL_BODY,
  type McpTool,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'

const listMyOrgsTool: McpTool = {
  name: 'list_my_orgs',
  description: LIST_MY_ORGS_DESCRIPTION,
  failureMessage: 'The organization list did not finish.',
  inputSchema: listMyOrgsInputSchema,
  invalidArguments: () => LIST_MY_ORGS_REJECTED,
  execute: executeListMyOrgs,
}

const getPracticeTool: McpTool = {
  name: 'get_practice',
  description: GET_PRACTICE_DESCRIPTION,
  failureMessage: 'The practice read did not finish.',
  inputSchema: getPracticeInputSchema,
  invalidArguments: () => GET_PRACTICE_REJECTED,
  execute: executeGetPractice,
}

const listPracticesTool: McpTool = {
  name: 'list_practices',
  description: LIST_PRACTICES_DESCRIPTION,
  failureMessage: 'The practice list did not finish.',
  inputSchema: listPracticesInputSchema,
  invalidArguments: () => LIST_PRACTICES_REJECTED,
  execute: executeListPractices,
}

const listDefinitionsTool: McpTool = {
  name: 'list_definitions',
  description: LIST_DEFINITIONS_DESCRIPTION,
  failureMessage: 'The definitions list did not finish.',
  inputSchema: listDefinitionsInputSchema,
  invalidArguments: () => LIST_DEFINITIONS_REJECTED,
  execute: executeListDefinitions,
}

const getDefinitionTool: McpTool = {
  name: 'get_definition',
  description: GET_DEFINITION_DESCRIPTION,
  failureMessage: 'The definition read did not finish.',
  inputSchema: getDefinitionInputSchema,
  invalidArguments: () => GET_DEFINITION_REJECTED,
  execute: executeGetDefinition,
}

const listIwmsRecordsTool: McpTool = {
  name: 'list_iwms_records',
  description: LIST_IWMS_RECORDS_DESCRIPTION,
  failureMessage: 'The IWMS list did not finish.',
  inputSchema: listIwmsRecordsInputSchema,
  invalidArguments: () => IWMS_INPUT_REJECTED,
  execute: executeListIwmsRecords,
}

const getIwmsRecordTool: McpTool = {
  name: 'get_iwms_record',
  description: GET_IWMS_RECORD_DESCRIPTION,
  failureMessage: 'The IWMS read did not finish.',
  inputSchema: getIwmsRecordInputSchema,
  invalidArguments: (_error, input) => rejectGetIwmsRecord(input),
  execute: executeGetIwmsRecord,
}

const createIwmsRecordTool: McpTool = {
  name: 'create_iwms_record',
  description: CREATE_IWMS_RECORD_DESCRIPTION,
  failureMessage: 'The create did not finish.',
  inputSchema: createIwmsRecordInputSchema,
  invalidArguments: (error) => rejectCreateIwmsRecord(error),
  execute: executeCreateIwmsRecord,
  audit: 'self',
  writes: true,
}

const updateIwmsRecordTool: McpTool = {
  name: 'update_iwms_record',
  description: UPDATE_IWMS_RECORD_DESCRIPTION,
  failureMessage: 'The update did not finish.',
  inputSchema: updateIwmsRecordInputSchema,
  invalidArguments: (error) => rejectUpdateIwmsRecord(error),
  execute: executeUpdateIwmsRecord,
  audit: 'self',
  writes: true,
}

const previewIwmsDeactivationTool: McpTool = {
  name: 'preview_iwms_deactivation',
  description: PREVIEW_IWMS_DEACTIVATION_DESCRIPTION,
  failureMessage: 'The preview did not finish.',
  inputSchema: previewIwmsDeactivationInputSchema,
  invalidArguments: (error) => rejectPreviewIwmsDeactivation(error),
  execute: executePreviewIwmsDeactivation,
  audit: 'self',
}

const confirmDocumentTool: McpTool = {
  name: 'confirm_document',
  description: CONFIRM_DOCUMENT_DESCRIPTION,
  failureMessage: 'The confirm did not finish.',
  inputSchema: confirmDocumentInputSchema,
  invalidArguments: (error) => rejectConfirmDocument(error),
  execute: executeConfirmDocument,
  audit: 'self',
  writes: true,
}

const getDocumentDownloadUrlTool: McpTool = {
  name: 'get_document_download_url',
  description: GET_DOCUMENT_DOWNLOAD_URL_DESCRIPTION,
  failureMessage: 'The download link was not issued.',
  inputSchema: getDocumentDownloadUrlInputSchema,
  execute: executeGetDocumentDownloadUrl,
}

const getKpiScopeTreeTool: McpTool = {
  name: 'get_kpi_scope_tree',
  description: GET_KPI_SCOPE_TREE_DESCRIPTION,
  failureMessage: 'The KPI scope tree did not finish.',
  inputSchema: getKpiScopeTreeInputSchema,
  invalidArguments: () => GET_KPI_SCOPE_TREE_REJECTED,
  execute: executeGetKpiScopeTree,
}

const getKpiHistoryTool: McpTool = {
  name: 'get_kpi_history',
  description: GET_KPI_HISTORY_DESCRIPTION,
  failureMessage: 'The KPI history did not finish.',
  inputSchema: getKpiHistoryToolInputSchema,
  invalidArguments: () => GET_KPI_HISTORY_REJECTED,
  execute: executeGetKpiHistory,
}

const deactivateIwmsRecordTool: McpTool = {
  name: 'deactivate_iwms_record',
  description: DEACTIVATE_IWMS_RECORD_DESCRIPTION,
  failureMessage: 'The deactivation did not finish.',
  inputSchema: deactivateIwmsRecordInputSchema,
  invalidArguments: (error) => rejectDeactivateIwmsRecord(error),
  execute: executeDeactivateIwmsRecord,
  audit: 'self',
  writes: true,
  deferWriteCharge: true,
}

export const MCP_TOOLS: readonly McpTool[] = [
  listMyOrgsTool,
  getPracticeTool,
  listPracticesTool,
  listDefinitionsTool,
  getDefinitionTool,
  listIwmsRecordsTool,
  getIwmsRecordTool,
  createIwmsRecordTool,
  confirmDocumentTool,
  getDocumentDownloadUrlTool,
  updateIwmsRecordTool,
  previewIwmsDeactivationTool,
  deactivateIwmsRecordTool,
  getKpiScopeTreeTool,
  getKpiHistoryTool,
]

export function findMcpTool(name: string): McpTool | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name)
}
