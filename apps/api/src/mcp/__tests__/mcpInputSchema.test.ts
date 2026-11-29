import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import {
  CREATE_IWMS_RESOURCES,
  createIwmsRecordInputSchema,
  UPDATE_IWMS_RESOURCES,
  updateIwmsRecordInputSchema,
} from '../iwmsWriteCatalog'
import { mcpToolListEntry } from '../mcpToolList'
import { mcpAuditDetailFields } from '../mcpToolContract'
import { MCP_TOOLS } from '../tools'

function jsonSchema(toolName: string): Record<string, unknown> {
  const tool = MCP_TOOLS.find((entry) => entry.name === toolName)
  if (tool == null) throw new Error(`missing ${toolName}`)
  return z.toJSONSchema(tool.inputSchema, { io: 'input' }) as Record<string, unknown>
}

describe('MCP tool input schemas', () => {
  it('advertises a root object and no root combinator for every tool', () => {
    expect(MCP_TOOLS.map((tool) => tool.name)).toEqual([
      'list_my_orgs',
      'get_my_account',
      'get_platform_status',
      'get_org_status',
      'get_security_events',
      'list_admin_records',
      'get_admin_record',
      'get_user_access',
      'list_feature_holders',
      'get_access_history',
      'get_practice',
      'list_practices',
      'list_definitions',
      'get_definition',
      'list_iwms_records',
      'get_iwms_record',
      'create_iwms_record',
      'confirm_document',
      'get_document_download_url',
      'update_iwms_record',
      'preview_iwms_deactivation',
      'deactivate_iwms_record',
      'get_kpi_scope_tree',
      'get_kpi_history',
      'create_admin_record',
      'update_admin_record',
      'delete_admin_record',
      'run_operator_action',
      'preview_admin_change',
      'apply_admin_change',
      'bulk_invite_users',
      'copy_user_access',
    ])
    for (const tool of MCP_TOOLS) {
      const schema = z.toJSONSchema(tool.inputSchema, { io: 'input' }) as Record<string, unknown>
      expect(schema.type, tool.name).toBe('object')
      expect(schema.oneOf, tool.name).toBeUndefined()
      expect(schema.anyOf, tool.name).toBeUndefined()
      expect(schema.allOf, tool.name).toBeUndefined()
    }
  })

  it('does not advertise practiceSlug on the IWMS tools', () => {
    const list = jsonSchema('list_iwms_records')
    const get = jsonSchema('get_iwms_record')
    const listProps = list.properties as Record<string, unknown>
    const getProps = get.properties as Record<string, unknown>
    expect(listProps.practiceSlug).toBeUndefined()
    expect(getProps.practiceSlug).toBeUndefined()
    expect(listProps.resource).toEqual(expect.any(Object))
    expect(getProps.slug).toEqual(expect.any(Object))
  })

  it('parses a flat root and leaves route-schema checks to the handler', () => {
    for (const resource of CREATE_IWMS_RESOURCES) {
      expect(
        createIwmsRecordInputSchema.safeParse({ resource, data: { name: 'North' } }).success,
        resource,
      ).toBe(true)
      expect(
        createIwmsRecordInputSchema.safeParse({
          resource,
          data: { name: 'North', extra: true },
        }).success,
        resource,
      ).toBe(true)
      expect(updateIwmsRecordInputSchema.safeParse({ resource, data: {} }).success, resource).toBe(
        true,
      )
    }
    for (const resource of UPDATE_IWMS_RESOURCES) {
      expect(
        updateIwmsRecordInputSchema.safeParse({ resource, slug: 'tag1', data: { name: 'South' } })
          .success,
        resource,
      ).toBe(true)
    }
    expect(
      updateIwmsRecordInputSchema.safeParse({ resource: 'org_profile', data: { notes: 'n' } })
        .success,
    ).toBe(true)
    expect(
      createIwmsRecordInputSchema.safeParse({ resource: 'org_profile', data: { notes: 'n' } })
        .success,
    ).toBe(false)
    expect(
      createIwmsRecordInputSchema.safeParse({ resource: 'other', data: { name: 'North' } }).success,
    ).toBe(false)
    expect(createIwmsRecordInputSchema.safeParse({ resource: 'location_tag' }).success).toBe(false)
    expect(
      createIwmsRecordInputSchema.safeParse({
        resource: 'location_tag',
        data: { name: 'North' },
        practiceSlug: 'other',
      }).success,
    ).toBe(false)
    expect(
      updateIwmsRecordInputSchema.safeParse({
        resource: 'location_tag',
        slug: 'tag1',
        data: { name: 'South' },
        extra: true,
      }).success,
    ).toBe(false)
  })

  it('lists eight create resources and eleven update resources, with slug optional', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const create = jsonSchema('create_iwms_record')
    const update = jsonSchema('update_iwms_record')
    const createProps = create.properties as Record<string, { enum?: string[] }>
    const updateProps = update.properties as Record<string, { enum?: string[] }>
    expect(create.type).toBe('object')
    expect(update.type).toBe('object')
    expect(create.oneOf).toBeUndefined()
    expect(create.anyOf).toBeUndefined()
    expect(create.allOf).toBeUndefined()
    expect(update.oneOf).toBeUndefined()
    expect(update.anyOf).toBeUndefined()
    expect(update.allOf).toBeUndefined()
    expect(createProps.resource?.enum).toEqual([...CREATE_IWMS_RESOURCES])
    expect(updateProps.resource?.enum).toEqual([...UPDATE_IWMS_RESOURCES])
    expect(CREATE_IWMS_RESOURCES).toHaveLength(9)
    expect(UPDATE_IWMS_RESOURCES).toHaveLength(11)
    expect(UPDATE_IWMS_RESOURCES).toContain('document')
    expect(CREATE_IWMS_RESOURCES).toContain('document')
    expect(createProps.practiceSlug).toBeUndefined()
    expect(updateProps.practiceSlug).toBeUndefined()
    expect(create.required).toEqual(['resource', 'data'])
    expect(update.required).toEqual(['resource', 'data'])
    expect(createProps.orgSlug).toEqual(expect.any(Object))
    expect(updateProps.orgSlug).toEqual(expect.any(Object))
    expect(create.required).not.toContain('orgSlug')
    expect(jsonSchema('list_my_orgs').properties).toEqual({})
    const platformGlobalTools = new Set([
      'list_my_orgs',
      'get_platform_status',
      'get_org_status',
      'get_security_events',
      'run_operator_action',
    ])
    for (const tool of MCP_TOOLS) {
      const schema = jsonSchema(tool.name)
      const properties = schema.properties as Record<string, unknown> | undefined
      const required = schema.required as string[] | undefined
      if (platformGlobalTools.has(tool.name)) {
        expect(properties?.orgSlug, tool.name).toBeUndefined()
        continue
      }
      expect(properties?.orgSlug, tool.name).toEqual(expect.any(Object))
      expect(required ?? [], tool.name).not.toContain('orgSlug')
    }
    expect(update.required).not.toContain('slug')
    for (const name of ['create_iwms_record', 'update_iwms_record']) {
      const tool = MCP_TOOLS.find((entry) => entry.name === name)
      expect(tool, name).toBeDefined()
      expect(mcpToolListEntry(tool!), name).not.toBeNull()
    }
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('copies only a non-empty iwmsResource into the audit details', () => {
    expect(mcpAuditDetailFields(undefined)).toEqual({})
    expect(mcpAuditDetailFields({})).toEqual({})
    expect(mcpAuditDetailFields({ iwmsResource: '' })).toEqual({})
    expect(mcpAuditDetailFields({ iwmsResource: 'contact' })).toEqual({ iwmsResource: 'contact' })
    expect(mcpAuditDetailFields({ actingOrgSource: 'chosen' })).toEqual({
      actingOrgSource: 'chosen',
    })
  })
})
