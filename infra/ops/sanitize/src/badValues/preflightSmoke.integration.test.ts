import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import '../testSetup/localOnly.js'
import type { MapEntry } from '../map/mapSchema.js'
import { loadLiveSchema, type SqlConn } from '../schema-coverage/liveSchema.js'
import { scanClassB } from './classBScan.js'

const database = 'sanitize_class_b_preflight'

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

const entries = [
  entry({ table: 'document', action: 'structural_remap', remap_domain: 'document_host' }),
  entry({ table: 'patient', column: 'id', action: 'structural_remap' }),
]

async function open(): Promise<Connection> {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
  await conn.query(`DROP DATABASE IF EXISTS \`${database}\``)
  await conn.query(`CREATE DATABASE \`${database}\``)
  await conn.query(`USE \`${database}\``)
  return conn
}

function asSql(conn: Connection): SqlConn {
  return {
    async query(sql: string, params?: unknown[]) {
      const [rows, fields] = await conn.query(sql, params as never[])
      return [rows, fields]
    },
  }
}

describe('class B preflight on a seeded database', () => {
  let conn: Connection

  beforeAll(async () => {
    conn = await open()
    await conn.query('CREATE TABLE `parent` (`id` INT NOT NULL PRIMARY KEY) ENGINE=InnoDB')
    await conn.query(
      'CREATE TABLE `document` (`id` INT NOT NULL PRIMARY KEY, `host_type` INT NOT NULL) ENGINE=InnoDB',
    )
    await conn.query('CREATE TABLE `patient` (`id` INT NOT NULL PRIMARY KEY) ENGINE=InnoDB')
    await conn.query(
      'CREATE TABLE `child` (`id` INT NOT NULL PRIMARY KEY, `parent_id` INT NULL, CONSTRAINT `fk_parent` FOREIGN KEY (`parent_id`) REFERENCES `parent` (`id`)) ENGINE=InnoDB',
    )
  })

  afterAll(async () => {
    await conn.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await conn.end()
  })

  it('stops on each planted kind the way --stop-after preflight does', async () => {
    await conn.query('DELETE FROM `child`')
    await conn.query('DELETE FROM `document`')
    await conn.query('DELETE FROM `patient`')
    await conn.query('DELETE FROM `parent`')
    await conn.query('INSERT INTO `document` (`id`, `host_type`) VALUES (1, 99)')
    const sql = asSql(conn)
    const schema = await loadLiveSchema(sql)
    await expect(scanClassB(sql, schema, entries)).rejects.toThrow(/document\.host_type count=1/)
    await conn.query('UPDATE `document` SET `host_type` = 1')
    await conn.query('INSERT INTO `patient` (`id`) VALUES (0)')
    await expect(scanClassB(sql, schema, entries)).rejects.toThrow(/patient\.id count=1/)
    await conn.query('DELETE FROM `patient`')
    await conn.query('INSERT INTO `patient` (`id`) VALUES (1)')
    await conn.query('SET FOREIGN_KEY_CHECKS = 0')
    for (let id = 1; id <= 1001; id += 1) {
      await conn.query('INSERT INTO `child` (`id`, `parent_id`) VALUES (?, 1)', [id])
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1')
    await expect(scanClassB(sql, schema, entries)).rejects.toThrow(/child\.parent_id count=1001/)
  })
})
