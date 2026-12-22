import { readSheet } from 'read-excel-file/node'

export type BulkInviteInput = {
  row_number: number
  email: string
  first_name: string
  last_name: string | null
}

export type BulkInviteParseResult = {
  rows: BulkInviteInput[]
  errors: { row_number: number; error: string }[]
}

export type BulkInviteBatchRow = {
  id: string
  email: string
  first_name: string
  last_name: string | null
  status: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function clean(value: unknown): string {
  return String(value ?? '').trim()
}

function headerKey(value: unknown): string {
  return clean(value).toLowerCase().replace(/[\s_-]+/g, '')
}

/**
 * Dependency-free RFC-4180 CSV parser supporting UTF-8 BOM, CRLF/LF newlines,
 * quoted fields, escaped double quotes (`""`), and skipping blank rows.
 */
function parseCsv(text: string): string[][] {
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }

    if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1
      row.push(field)
      field = ''
      if (row.some(cell => cell.trim() !== '')) rows.push(row)
      row = []
    } else if (ch === '\n') {
      row.push(field)
      field = ''
      if (row.some(cell => cell.trim() !== '')) rows.push(row)
      row = []
    } else {
      field += ch
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field)
    if (row.some(cell => cell.trim() !== '')) rows.push(row)
  }

  return rows
}

export async function parseBulkInviteFile(file: File): Promise<BulkInviteParseResult> {
  const buffer = Buffer.from(await file.arrayBuffer())
  const isCsv = file.name.toLowerCase().endsWith('.csv')
  const rawRows: unknown[][] = isCsv
    ? parseCsv(buffer.toString('utf8'))
    : await readSheet(buffer)

  if (rawRows.length <= 1) {
    return { rows: [], errors: [] }
  }

  const headers = rawRows[0].map(cell => headerKey(cell))
  const dataRows = rawRows.slice(1)

  const parsedRows: BulkInviteInput[] = []
  const errors: BulkInviteParseResult['errors'] = []

  dataRows.forEach((cells, index) => {
    const normalized: Record<string, string> = {}
    headers.forEach((key, colIdx) => {
      if (key) normalized[key] = clean(cells[colIdx])
    })

    const email = clean(normalized.email).toLowerCase()
    const firstName = clean(normalized.firstname)
    const lastName = clean(normalized.surname) || null
    const row_number = index + 2

    if (!email || !EMAIL_RE.test(email)) {
      errors.push({ row_number, error: 'Valid email is required.' })
      return
    }

    if (!firstName) {
      errors.push({ row_number, error: 'First name is required.' })
      return
    }

    parsedRows.push({ row_number, email, first_name: firstName, last_name: lastName })
  })

  return { rows: parsedRows, errors }
}

export function queueBulkInviteProcessor(batchId: string, cookie: string | null) {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL
  if (!siteUrl) return
  void fetch(new URL('/api/admin/bulk-invites/process', siteUrl), {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify({ batch_id: batchId }),
  }).catch(() => {})
}
