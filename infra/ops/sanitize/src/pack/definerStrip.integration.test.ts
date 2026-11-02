import { spawn } from 'node:child_process'
import mysql from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { mysqlDefaultsFile } from '../mysqlDefaults.js'
import { definerStrip } from './definerStrip.js'

function databaseName(): string {
  return process.env.DB_NAME ?? 'quiver_sanitize'
}

async function dumpProbe(password: string): Promise<string> {
  const defaults = mysqlDefaultsFile(password)
  const child = spawn(
    'mysqldump',
    [
      `--defaults-extra-file=${defaults.path}`,
      '--host',
      process.env.DB_HOST ?? '127.0.0.1',
      '--port',
      process.env.DB_PORT ?? '3306',
      '--user',
      process.env.DB_USER ?? 'root',
      '--triggers',
      '--no-tablespaces',
      '--skip-comments',
      databaseName(),
      'sanitize_definer_probe',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  child.stderr?.resume()
  const chunks: Buffer[] = []
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
  const code = await new Promise<number | null>((resolve) => child.once('close', resolve))
  defaults.remove()
  if (code !== 0) throw new Error(`mysqldump exited ${code ?? 'null'}`)
  return Buffer.concat(chunks).toString('utf8')
}

async function scrub(sql: string): Promise<string> {
  const chunks: Buffer[] = []
  const strip = definerStrip()
  const done = new Promise<string>((resolve, reject) => {
    strip.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
    strip.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    strip.on('error', reject)
  })
  strip.end(sql)
  return done
}

describe('definer strip on MySQL 8.0 (QVR-20-AC8)', () => {
  it('creates a trigger and leaves no DEFINER= in the restored dump', async () => {
    const password = process.env.DB_PASSWORD ?? 'root'
    const database = databaseName()
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password,
      multipleStatements: true,
      connectTimeout: 5000,
    })
    try {
      await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\``)
      await conn.query(`USE \`${database}\``)
      await conn.query('DROP TRIGGER IF EXISTS tr_probe')
      await conn.query('DROP TABLE IF EXISTS sanitize_definer_probe')
      await conn.query('CREATE TABLE sanitize_definer_probe (id INT PRIMARY KEY, a INT)')
      await conn.query(
        'CREATE TRIGGER tr_probe BEFORE INSERT ON sanitize_definer_probe FOR EACH ROW SET NEW.a = 1',
      )
      const raw = await dumpProbe(password)
      expect(raw).toContain('DEFINER=')
      const restored = await scrub(raw)
      const outsideLiterals = restored.replace(/'[^'\\]*(?:\\.[^'\\]*)*'/g, "''")
      expect(outsideLiterals).not.toContain('DEFINER=')
      expect(restored).toContain('TRIGGER `tr_probe`')
    } finally {
      await conn.query('DROP TRIGGER IF EXISTS tr_probe')
      await conn.query('DROP TABLE IF EXISTS sanitize_definer_probe')
      await conn.end()
    }
  })
})
