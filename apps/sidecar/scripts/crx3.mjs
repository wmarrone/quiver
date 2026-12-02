import { Buffer } from 'node:buffer'
import crypto from 'node:crypto'
import { URL } from 'node:url'
import zlib from 'node:zlib'

const CRX_MAGIC = Buffer.from('Cr24', 'ascii')
const CRX3_SIGNED_DATA_PREFIX = Buffer.from('CRX3 SignedData\0', 'ascii')
const DOS_FIXED_TIME = 0x0000
const DOS_FIXED_DATE = 0x0021 // 1980-01-01 00:00:00
const ZIP_UTF8_FLAG = 0x0800
const ZIP_METHOD_STORED = 0
const ZIP_METHOD_DEFLATE = 8
const EXTENSION_ID_PATTERN = /^[a-p]{32}$/

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32(bytes) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function encodeVarint(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Varint must be a non-negative integer, got ${value}`)
  }
  const bytes = []
  let v = value
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80)
    v = Math.floor(v / 128)
  }
  bytes.push(v)
  return Buffer.from(bytes)
}

function encodeLengthDelimited(fieldNumber, payload) {
  const tag = encodeVarint(fieldNumber * 8 + 2)
  const len = encodeVarint(payload.length)
  return Buffer.concat([tag, len, payload])
}

function readVarint(buf, offset) {
  let result = 0
  let multiplier = 1
  let pos = offset
  while (pos < buf.length) {
    const byte = buf[pos]
    pos += 1
    result += (byte & 0x7f) * multiplier
    if ((byte & 0x80) === 0) {
      return { value: result, nextOffset: pos }
    }
    multiplier *= 128
    if (multiplier > 2 ** 49) throw new Error('Protobuf varint overflow')
  }
  throw new Error('Truncated protobuf varint')
}

function parseProtobufFields(buf) {
  const fields = []
  let offset = 0
  while (offset < buf.length) {
    const tag = readVarint(buf, offset)
    offset = tag.nextOffset
    const fieldNumber = Math.floor(tag.value / 8)
    const wireType = tag.value & 7
    if (wireType === 0) {
      const val = readVarint(buf, offset)
      offset = val.nextOffset
      fields.push({ fieldNumber, wireType, value: val.value })
    } else if (wireType === 2) {
      const len = readVarint(buf, offset)
      offset = len.nextOffset
      if (offset + len.value > buf.length) {
        throw new Error(`Truncated protobuf field ${fieldNumber}`)
      }
      fields.push({
        fieldNumber,
        wireType,
        value: buf.subarray(offset, offset + len.value),
      })
      offset += len.value
    } else {
      throw new Error(`Unsupported CRX3 protobuf wire type ${wireType}`)
    }
  }
  return fields
}

export function deriveExtensionIdFromPublicKeyDer(spkiDer) {
  const digest = crypto.createHash('sha256').update(spkiDer).digest()
  let id = ''
  for (let i = 0; i < 16; i++) {
    const byte = digest[i]
    id += String.fromCharCode(97 + (byte >> 4))
    id += String.fromCharCode(97 + (byte & 0x0f))
  }
  return id
}

function validateZipEntryName(name) {
  if (
    typeof name !== 'string' ||
    name.length === 0 ||
    name.startsWith('/') ||
    name.includes('\\') ||
    name.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  ) {
    throw new Error(`Invalid ZIP entry path "${name}"`)
  }
}

function buildZipEntryChunks(entry, localOffset) {
  const nameBuf = Buffer.from(entry.name, 'utf8')
  const rawBuf = Buffer.from(entry.data)
  const compressed = zlib.deflateRawSync(rawBuf, { level: 9 })
  const checksum = crc32(rawBuf)

  const localHeader = Buffer.alloc(30)
  localHeader.writeUInt32LE(0x04034b50, 0)
  localHeader.writeUInt16LE(20, 4)
  localHeader.writeUInt16LE(ZIP_UTF8_FLAG, 6)
  localHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, 8)
  localHeader.writeUInt16LE(DOS_FIXED_TIME, 10)
  localHeader.writeUInt16LE(DOS_FIXED_DATE, 12)
  localHeader.writeUInt32LE(checksum, 14)
  localHeader.writeUInt32LE(compressed.length, 18)
  localHeader.writeUInt32LE(rawBuf.length, 22)
  localHeader.writeUInt16LE(nameBuf.length, 26)
  localHeader.writeUInt16LE(0, 28)

  const centralHeader = Buffer.alloc(46)
  centralHeader.writeUInt32LE(0x02014b50, 0)
  centralHeader.writeUInt16LE((3 << 8) | 20, 4)
  centralHeader.writeUInt16LE(20, 6)
  centralHeader.writeUInt16LE(ZIP_UTF8_FLAG, 8)
  centralHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, 10)
  centralHeader.writeUInt16LE(DOS_FIXED_TIME, 12)
  centralHeader.writeUInt16LE(DOS_FIXED_DATE, 14)
  centralHeader.writeUInt32LE(checksum, 16)
  centralHeader.writeUInt32LE(compressed.length, 20)
  centralHeader.writeUInt32LE(rawBuf.length, 24)
  centralHeader.writeUInt16LE(nameBuf.length, 28)
  centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38)
  centralHeader.writeUInt32LE(localOffset, 42)

  return {
    local: [localHeader, nameBuf, compressed],
    central: [centralHeader, nameBuf],
    localBytes: localHeader.length + nameBuf.length + compressed.length,
  }
}

export function buildDeterministicZip(entries) {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const seen = new Set()
  const localChunks = []
  const centralChunks = []
  let localOffset = 0

  for (const entry of sorted) {
    validateZipEntryName(entry.name)
    if (seen.has(entry.name)) throw new Error(`Duplicate ZIP entry "${entry.name}"`)
    seen.add(entry.name)

    const built = buildZipEntryChunks(entry, localOffset)
    localChunks.push(...built.local)
    centralChunks.push(...built.central)
    localOffset += built.localBytes
  }

  const centralDir = Buffer.concat(centralChunks)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(sorted.length, 8)
  eocd.writeUInt16LE(sorted.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(localOffset, 16)

  return Buffer.concat([...localChunks, centralDir, eocd])
}

export function extractZipEntries(zipBytes) {
  const buf = Buffer.from(zipBytes)
  const minOffset = Math.max(0, buf.length - 65557)
  let eocdOffset = -1
  for (let pos = buf.length - 22; pos >= minOffset; pos--) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdOffset = pos
      break
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP archive: missing end-of-central-directory')

  const entryCount = buf.readUInt16LE(eocdOffset + 10)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  const entries = new Map()
  let pos = cdOffset

  for (let i = 0; i < entryCount; i++) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('Invalid ZIP central directory entry')
    }
    const method = buf.readUInt16LE(pos + 10)
    const expectedCrc = buf.readUInt32LE(pos + 16)
    const compSize = buf.readUInt32LE(pos + 20)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localOffset = buf.readUInt32LE(pos + 42)
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header for "${name}"`)
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26)
    const localExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    const slice = buf.subarray(dataStart, dataStart + compSize)
    let plain
    if (method === ZIP_METHOD_DEFLATE) {
      plain = zlib.inflateRawSync(slice)
    } else if (method === ZIP_METHOD_STORED) {
      plain = Buffer.from(slice)
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for "${name}"`)
    }
    if (crc32(plain) !== expectedCrc) {
      throw new Error(`ZIP CRC32 mismatch for "${name}"`)
    }
    entries.set(name, plain)
  }
  return entries
}

function buildSignedPayload(signedHeaderData, zipBytes) {
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32LE(signedHeaderData.length, 0)
  return Buffer.concat([CRX3_SIGNED_DATA_PREFIX, lenBuf, signedHeaderData, zipBytes])
}

export function signCrx3(zipBytes, privateKeyPem) {
  const zipBuf = Buffer.from(zipBytes)
  const privateKey = crypto.createPrivateKey(privateKeyPem)
  if (privateKey.asymmetricKeyType !== 'rsa') {
    throw new Error(`CRX3 signing requires an RSA key, got ${privateKey.asymmetricKeyType}`)
  }
  const bits = privateKey.asymmetricKeyDetails?.modulusLength ?? 0
  if (bits < 2048) {
    throw new Error(`CRX3 signing requires at least a 2048-bit RSA key, got ${bits} bits`)
  }

  const spkiDer = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
  const crxIdBytes = crypto.createHash('sha256').update(spkiDer).digest().subarray(0, 16)
  const signedHeaderData = encodeLengthDelimited(1, crxIdBytes)
  const signature = crypto.sign(
    'RSA-SHA256',
    buildSignedPayload(signedHeaderData, zipBuf),
    privateKey,
  )

  const proof = Buffer.concat([
    encodeLengthDelimited(1, spkiDer),
    encodeLengthDelimited(2, signature),
  ])
  const header = Buffer.concat([
    encodeLengthDelimited(2, proof),
    encodeLengthDelimited(10000, signedHeaderData),
  ])

  const preamble = Buffer.alloc(12)
  CRX_MAGIC.copy(preamble, 0)
  preamble.writeUInt32LE(3, 4)
  preamble.writeUInt32LE(header.length, 8)

  return {
    crxBytes: Buffer.concat([preamble, header, zipBuf]),
    extensionId: deriveExtensionIdFromPublicKeyDer(spkiDer),
  }
}

function findMatchingRsaProof(headerFields, crxIdBytes) {
  for (const field of headerFields) {
    if (field.fieldNumber !== 2 || field.wireType !== 2) continue
    const proofFields = parseProtobufFields(field.value)
    const pubField = proofFields.find((f) => f.fieldNumber === 1 && f.wireType === 2)
    const sigField = proofFields.find((f) => f.fieldNumber === 2 && f.wireType === 2)
    if (!pubField || !sigField) continue
    const candidateId = crypto.createHash('sha256').update(pubField.value).digest().subarray(0, 16)
    if (candidateId.equals(crxIdBytes)) {
      return { publicKeyDer: pubField.value, signature: sigField.value }
    }
  }
  return null
}

export function verifyCrx3Signature(crxBytes) {
  const buf = Buffer.from(crxBytes)
  if (buf.length < 12 || !buf.subarray(0, 4).equals(CRX_MAGIC)) {
    throw new Error('Invalid CRX3 artifact: missing Cr24 magic header')
  }
  const version = buf.readUInt32LE(4)
  if (version !== 3) throw new Error(`Unsupported CRX version ${version} (expected 3)`)
  const headerLen = buf.readUInt32LE(8)
  if (headerLen === 0 || 12 + headerLen >= buf.length) {
    throw new Error('Invalid CRX3 header length')
  }

  const headerFields = parseProtobufFields(buf.subarray(12, 12 + headerLen))
  const signedDataField = headerFields.find((f) => f.fieldNumber === 10000 && f.wireType === 2)
  if (!signedDataField) throw new Error('CRX3 header missing signed_header_data')

  const crxIdField = parseProtobufFields(signedDataField.value).find(
    (f) => f.fieldNumber === 1 && f.wireType === 2,
  )
  if (!crxIdField || crxIdField.value.length !== 16) {
    throw new Error('CRX3 signed_header_data missing valid 16-byte crx_id')
  }

  const match = findMatchingRsaProof(headerFields, crxIdField.value)
  if (!match) throw new Error('CRX3 header missing RSA proof matching crx_id')

  const publicKey = crypto.createPublicKey({
    key: match.publicKeyDer,
    format: 'der',
    type: 'spki',
  })
  if (
    publicKey.asymmetricKeyType !== 'rsa' ||
    (publicKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
  ) {
    throw new Error('CRX3 public key must be RSA >= 2048 bits')
  }

  const zipBytes = buf.subarray(12 + headerLen)
  const verified = crypto.verify(
    'RSA-SHA256',
    buildSignedPayload(signedDataField.value, zipBytes),
    publicKey,
    match.signature,
  )
  if (!verified) throw new Error('CRX3 RSA-SHA256 signature verification failed')

  const zipEntries = extractZipEntries(zipBytes)
  const manifestRaw = zipEntries.get('manifest.json')
  if (!manifestRaw) throw new Error('CRX3 ZIP payload missing manifest.json')
  const manifest = JSON.parse(manifestRaw.toString('utf8'))
  if (typeof manifest?.version !== 'string' || manifest.version.length === 0) {
    throw new Error('CRX3 manifest.json missing valid version')
  }

  return {
    extensionId: deriveExtensionIdFromPublicKeyDer(match.publicKeyDer),
    manifestVersion: manifest.version,
    manifest,
    zipEntries,
  }
}

function escapeXmlAttr(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export function buildUpdatesXml({ extensionId, codebaseUrl, version }) {
  if (!EXTENSION_ID_PATTERN.test(extensionId)) {
    throw new Error(`Invalid Chrome extension ID "${extensionId}"`)
  }
  const parsed = new URL(codebaseUrl)
  if (parsed.protocol !== 'https:' || !parsed.pathname.endsWith('.crx')) {
    throw new Error(`Invalid updates.xml codebase URL "${codebaseUrl}"`)
  }
  if (typeof version !== 'string' || !/^\d+(?:\.\d+){0,3}$/.test(version)) {
    throw new Error(`Invalid updates.xml version "${version}"`)
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gupdate xmlns="http://www.google.com/update2/response" protocol="2.0">',
    `  <app appid="${escapeXmlAttr(extensionId)}">`,
    `    <updatecheck codebase="${escapeXmlAttr(codebaseUrl)}" version="${escapeXmlAttr(version)}" />`,
    '  </app>',
    '</gupdate>',
    '',
  ].join('\n')
}

function extractXmlAttributes(tagSource) {
  const attrs = {}
  const pattern = /\b([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)"/g
  let match
  while ((match = pattern.exec(tagSource)) !== null) {
    attrs[match[1]] = match[2]
  }
  return attrs
}

export function parseUpdatesXml(xmlText) {
  if (typeof xmlText !== 'string' || xmlText.trim().length === 0) {
    throw new Error('updates.xml body is empty')
  }
  if (/<(?:!doctype\s+html|html)\b/i.test(xmlText)) {
    throw new Error('updates.xml returned an HTML document instead of update XML')
  }
  const gupdateMatch = /<gupdate\b([^>]*)>/i.exec(xmlText)
  if (!gupdateMatch) throw new Error('updates.xml missing <gupdate> root element')
  const gupdateAttrs = extractXmlAttributes(gupdateMatch[1])
  if (
    gupdateAttrs.xmlns !== 'http://www.google.com/update2/response' ||
    gupdateAttrs.protocol !== '2.0'
  ) {
    throw new Error('updates.xml <gupdate> missing required xmlns or protocol="2.0"')
  }

  const appMatch = /<app\b([^>]*)>/i.exec(xmlText)
  if (!appMatch) throw new Error('updates.xml missing <app> element')
  const appAttrs = extractXmlAttributes(appMatch[1])

  const checkMatch = /<updatecheck\b([^>]*)\/?>/i.exec(xmlText)
  if (!checkMatch) throw new Error('updates.xml missing <updatecheck> element')
  const checkAttrs = extractXmlAttributes(checkMatch[1])

  const appid = appAttrs.appid ?? ''
  const codebase = checkAttrs.codebase ?? ''
  const version = checkAttrs.version ?? ''
  if (!EXTENSION_ID_PATTERN.test(appid) || codebase.length === 0 || version.length === 0) {
    throw new Error('updates.xml missing valid appid, codebase, or version attributes')
  }
  return { appid, codebase, version }
}
