import fs from 'node:fs'
import path from 'node:path'
import { deflateRawSync } from 'node:zlib'

/**
 * Minimal ZIP (stored or deflated) writer for small asset bundles.
 * No external dependency — safe in the slim API image (no `zip` binary).
 */

type ZipEntry = {
  name: string
  data: Buffer
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
    }
  }
  return (c ^ 0xffffffff) >>> 0
}

function dosDateTime(d = new Date()): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear())
  const time =
    ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() / 2) & 0x1f)
  const date =
    (((year - 1980) & 0x7f) << 9) | (((d.getMonth() + 1) & 0xf) << 5) | (d.getDate() & 0x1f)
  return { time, date }
}

/**
 * Build a .zip buffer from in-memory files. Entry names use `/` separators.
 */
export function buildZipBuffer(entries: ZipEntry[]): Buffer {
  const { time: dosTime, date: dosDate } = dosDateTime()
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8')
    const uncompressed = entry.data
    const compressed = deflateRawSync(uncompressed)
    const useDeflate = compressed.length < uncompressed.length
    const payload = useDeflate ? compressed : uncompressed
    const method = useDeflate ? 8 : 0
    const crc = crc32(uncompressed)

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4) // version needed
    localHeader.writeUInt16LE(0, 6) // flags
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt16LE(dosTime, 10)
    localHeader.writeUInt16LE(dosDate, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(payload.length, 18)
    localHeader.writeUInt32LE(uncompressed.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28) // extra length

    const local = Buffer.concat([localHeader, nameBuf, payload])
    localParts.push(local)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4) // version made by
    centralHeader.writeUInt16LE(20, 6) // version needed
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt16LE(dosTime, 12)
    centralHeader.writeUInt16LE(dosDate, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(payload.length, 20)
    centralHeader.writeUInt32LE(uncompressed.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30) // extra
    centralHeader.writeUInt16LE(0, 32) // comment
    centralHeader.writeUInt16LE(0, 34) // disk start
    centralHeader.writeUInt16LE(0, 36) // internal attrs
    centralHeader.writeUInt32LE(0, 38) // external attrs
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(Buffer.concat([centralHeader, nameBuf]))
    offset += local.length
  }

  const centralDir = Buffer.concat(centralParts)
  const localDir = Buffer.concat(localParts)

  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralDir.length, 12)
  end.writeUInt32LE(localDir.length, 16)
  end.writeUInt16LE(0, 20)

  return Buffer.concat([localDir, centralDir, end])
}

/** Recursively collect files under `dir` as zip entries with paths relative to `dir`. */
export function collectZipEntriesFromDir(dir: string, prefix = ''): ZipEntry[] {
  const out: ZipEntry[] = []
  for (const name of fs.readdirSync(dir).sort()) {
    if (name === '.DS_Store' || name.endsWith('.skill')) continue
    const full = path.join(dir, name)
    const rel = prefix ? `${prefix}/${name}` : name
    const st = fs.statSync(full)
    if (st.isDirectory()) {
      out.push(...collectZipEntriesFromDir(full, rel))
    } else if (st.isFile()) {
      out.push({ name: rel.replace(/\\/g, '/'), data: fs.readFileSync(full) })
    }
  }
  return out
}
