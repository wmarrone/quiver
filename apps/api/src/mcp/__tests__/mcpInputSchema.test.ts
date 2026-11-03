import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  createIwmsRecordInputSchema,
  IWMS_WRITES,
  updateIwmsRecordInputSchema,
  type IwmsWriteResource,
} from '../iwmsWriteCatalog'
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
      'get_practice',
      'list_practices',
      'list_definitions',
      'get_definition',
      'list_iwms_records',
      'get_iwms_record',
      'create_iwms_record',
      'update_iwms_record',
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

  it('gives every catalog resource a create and update input schema', () => {
    const resources = Object.keys(IWMS_WRITES) as IwmsWriteResource[]
    expect(resources.length).toBeGreaterThan(0)
    for (const resource of resources) {
      const entry = IWMS_WRITES[resource]
      expect(entry.createSchema).toBeDefined()
      expect(entry.patchSchema).toBeDefined()
      expect(
        createIwmsRecordInputSchema.safeParse({ resource, data: { name: 'North' } }).success,
      ).toBe(true)
      expect(
        updateIwmsRecordInputSchema.safeParse({
          resource,
          slug: 'tag1',
          data: { name: 'South' },
        }).success,
      ).toBe(true)
      expect(
        createIwmsRecordInputSchema.safeParse({
          resource,
          data: { name: 'North', extra: true },
        }).success,
      ).toBe(false)
      expect(
        updateIwmsRecordInputSchema.safeParse({
          resource,
          slug: 'tag1',
          data: {},
        }).success,
      ).toBe(false)
    }
    expect(
      createIwmsRecordInputSchema.safeParse({ resource: 'other', data: { name: 'North' } }).success,
    ).toBe(false)
  })

  it('copies only a non-empty iwmsResource into the audit details', () => {
    expect(mcpAuditDetailFields(undefined)).toEqual({})
    expect(mcpAuditDetailFields({})).toEqual({})
    expect(mcpAuditDetailFields({ iwmsResource: '' })).toEqual({})
    expect(mcpAuditDetailFields({ iwmsResource: 'contact' })).toEqual({ iwmsResource: 'contact' })
  })
})
