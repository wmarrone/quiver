import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import {
  createDefinerState,
  definerStrip,
  finishDefiner,
  pushDefiner,
  scrubSql,
} from './definerStrip.js'

function run(sql: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    Readable.from([sql])
      .pipe(definerStrip())
      .on('data', (chunk: Buffer) => chunks.push(chunk))
      .on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      .on('error', reject)
  })
}

describe('definerStrip (QVR-20-AC7)', () => {
  it('strips DEFINER from DDL and versioned comments, not from INSERT values', async () => {
    const sql = [
      'CREATE DEFINER=`admin`@`%` TRIGGER t BEFORE INSERT ON x FOR EACH ROW SET NEW.a = 1;',
      '/*!50017 DEFINER=`admin`@`%`*/',
      "INSERT INTO t VALUES ('DEFINER=');",
    ].join('\n')
    const out = await run(sql)
    expect(out).not.toMatch(/CREATE DEFINER=/)
    expect(out).not.toMatch(/50017 DEFINER=/)
    expect(out).toContain("VALUES ('DEFINER=')")
  })

  it('keeps quoted escapes and strips a DEFINER that arrives in pieces', () => {
    expect(scrubSql("INSERT INTO t VALUES ('a\\'b');")).toContain("a\\'b")
    expect(scrubSql('/*!50013 DEFINER="a"@"%"*/')).not.toContain('DEFINER')
    expect(scrubSql("REPLACE INTO t VALUES ('DEFINER=');")).toContain('DEFINER=')
    const split = createDefinerState()
    const head = pushDefiner(split, 'CREATE D')
    const tail = pushDefiner(split, 'EFINER=`root`@`localhost` TABLE t (a INT);')
    expect(head + tail + finishDefiner(split)).not.toContain('DEFINER')
    const open = createDefinerState()
    expect(pushDefiner(open, "SELECT 'unterminated")).toContain('unterminated')
    expect(finishDefiner(open)).toBe('')
    const short = createDefinerState()
    expect(pushDefiner(short, 'SELECT 1')).toBe('')
    expect(finishDefiner(short)).toBe('SELECT 1')
    const plain = createDefinerState()
    expect(pushDefiner(plain, 'CREATE TABLE t (a INT)')).not.toContain('D')
    expect(scrubSql('create definer=`a`@`%` table t (a int);').toLowerCase()).not.toContain(
      'definer=',
    )
  })

  it('holds a trailing DEFINER prefix and keeps a D that is not one', () => {
    const held = createDefinerState()
    const head = pushDefiner(held, 'CREATE DEFINER=`a`@`%` SELECT D')
    expect(head.endsWith('D')).toBe(false)
    expect(held.hold).toBe('D')
    const tail = pushDefiner(held, 'ATE;')
    expect(`${head}${tail}${finishDefiner(held)}`).toContain('DATE')
    const dated = createDefinerState()
    const out = pushDefiner(dated, 'CREATE DEFINER=`a`@`%` SELECT DATE')
    expect(out).toContain('DATE')
    expect(dated.hold).toBe('')
    const long = createDefinerState()
    const word = pushDefiner(long, `CREATE DEFINER=\`a\`@\`%\` SELECT D${'x'.repeat(81)}`)
    expect(word).toContain('x')
    expect(long.hold).toBe('')
  })

  it('strips DEFINER from a MySQL 8.0.46 dump and round-trips a split emoji', async () => {
    const captured = [
      'DELIMITER ;;',
      '/*!50003 CREATE*/ /*!50017 DEFINER=`root`@`localhost`*/ /*!50003 TRIGGER `tr` BEFORE INSERT ON `t` FOR EACH ROW SET NEW.a = 1 */;;',
      'DELIMITER ;',
      'DELIMITER ;;',
      'CREATE DEFINER=`root`@`localhost` PROCEDURE `p`()',
      'SELECT 1 ;;',
      'DELIMITER ;',
      '/*!50001 CREATE ALGORITHM=UNDEFINED */',
      '/*!50013 DEFINER=`root`@`localhost` SQL SECURITY DEFINER */',
      '/*!50001 VIEW `v` AS select `t`.`id` AS `id` from `t` */;',
      '/*!50003 CREATE*/ /*!50020 DEFINER=`root`@`localhost`*/ /*!50003 PROCEDURE `q`() SELECT 1 */;;',
      "INSERT INTO t VALUES ('DEFINER=');",
    ].join('\n')
    const out = await run(captured)
    const outsideLiterals = out.replace(/'[^'\\]*(?:\\.[^'\\]*)*'/g, "''")
    expect(outsideLiterals).not.toContain('DEFINER=')
    expect(out).toContain("VALUES ('DEFINER=')")
    expect(out).toContain('TRIGGER `tr`')
    expect(out).toContain('PROCEDURE `p`')
    expect(out).toContain('VIEW `v`')
    const emoji = Buffer.from('😀')
    const head = Buffer.concat([Buffer.from("INSERT INTO t VALUES ('"), emoji.subarray(0, 2)])
    const tail = Buffer.concat([emoji.subarray(2), Buffer.from("');\n")])
    const chunks: Buffer[] = []
    const strip = definerStrip()
    const text = await new Promise<string>((resolve, reject) => {
      strip.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)))
      strip.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      strip.on('error', reject)
      strip.write(head)
      strip.write(tail)
      strip.end()
    })
    expect(text).toContain('😀')
    expect(text).toContain("VALUES ('")
  })
})
