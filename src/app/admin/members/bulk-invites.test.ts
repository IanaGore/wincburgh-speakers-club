import { describe, expect, it } from 'vitest'
import { parseBulkInviteFile } from './bulk-invites'

/**
 * Minimal pure-Node stored ZIP builder (zero extra devDependencies) so we can
 * verify `read-excel-file/node` parses a real `.xlsx` archive end-to-end.
 */
function crc32(buf: Buffer): number {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function buildZip(entries: { name: string; content: string }[]): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const dataBuf = Buffer.from(entry.content, 'utf8')
    const crc = crc32(dataBuf)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8) // STORE (uncompressed)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(dataBuf.length, 18)
    local.writeUInt32LE(dataBuf.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    local.writeUInt16LE(0, 28)

    localParts.push(local, nameBuf, dataBuf)

    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(0, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(dataBuf.length, 20)
    central.writeUInt32LE(dataBuf.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)

    centralParts.push(central, nameBuf)
    offset += local.length + nameBuf.length + dataBuf.length
  }

  const centralBuf = Buffer.concat(centralParts)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBuf.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralBuf, end])
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function buildXlsx(rows: string[][]): Uint8Array {
  const colLetter = (idx: number) => String.fromCharCode(65 + idx)
  const sheetRows = rows
    .map((cells, rIdx) => {
      const rowNum = rIdx + 1
      const cellXml = cells
        .map(
          (val, cIdx) =>
            `<c r="${colLetter(cIdx)}${rowNum}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`,
        )
        .join('')
      return `<row r="${rowNum}">${cellXml}</row>`
    })
    .join('')

  return new Uint8Array(buildZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '</Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'xl/workbook.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets><sheet name="Members" sheetId="1" r:id="rId1"/></sheets>' +
        '</workbook>',
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '</Relationships>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content:
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<sheetData>${sheetRows}</sheetData>` +
        '</worksheet>',
    },
  ]))
}

describe('parseBulkInviteFile', () => {
  it('maps real .xlsx spreadsheet columns and rejects invalid rows', async () => {
    const buffer = buildXlsx([
      ['email', 'firstname', 'surname'],
      ['alice@example.com', 'Alice', 'Smith'],
      ['bad-email', 'Bob', 'Jones'],
    ])
    const file = new File([buffer as BlobPart], 'members.xlsx')

    const result = await parseBulkInviteFile(file)

    expect(result.rows).toEqual([
      { row_number: 2, email: 'alice@example.com', first_name: 'Alice', last_name: 'Smith' },
    ])
    expect(result.errors).toEqual([
      { row_number: 3, error: 'Valid email is required.' },
    ])
  })

  it('parses UTF-8 BOM CSV files with quoted values and spaced headers', async () => {
    const csv =
      '\uFEFFEmail,First Name,Surname\r\n' +
      '"ALICE@EXAMPLE.COM","Alice","O""Connor"\r\n' +
      'missing-name@example.com,"","Test"\r\n' +
      '\r\n'
    const file = new File([csv], 'members.csv', { type: 'text/csv' })

    const result = await parseBulkInviteFile(file)

    expect(result.rows).toEqual([
      { row_number: 2, email: 'alice@example.com', first_name: 'Alice', last_name: 'O"Connor' },
    ])
    expect(result.errors).toEqual([
      { row_number: 3, error: 'First name is required.' },
    ])
  })

  it('handles empty spreadsheets gracefully', async () => {
    const result = await parseBulkInviteFile(new File([''], 'empty.csv', { type: 'text/csv' }))
    expect(result).toEqual({ rows: [], errors: [] })
  })
})
