const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { inflateRawSync, crc32 } = require('node:zlib')
const { writeXlsx } = require('../dist/modules/evidence/infrastructure/adapters/xlsx-writer.adapter')
const { writePdf } = require('../dist/modules/evidence/infrastructure/adapters/pdf-writer.adapter')
const {
  EXPORT_COLUMNS,
  exportDocument,
  exportMatches,
} = require('../dist/modules/evidence/domain/rules/export-file.rules')

/** Reads every entry of a zip the way a spreadsheet program would: through the central directory. */
function unzip(buf) {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  assert.ok(end >= 0, 'end of central directory')
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  const out = {}
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50)
    const crc = buf.readUInt32LE(at + 16),
      csize = buf.readUInt32LE(at + 20),
      size = buf.readUInt32LE(at + 24),
      nlen = buf.readUInt16LE(at + 28),
      xlen = buf.readUInt16LE(at + 30),
      clen = buf.readUInt16LE(at + 32),
      local = buf.readUInt32LE(at + 42)
    const name = buf.subarray(at + 46, at + 46 + nlen).toString('utf8')
    assert.equal(buf.readUInt32LE(local), 0x04034b50)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = inflateRawSync(buf.subarray(start, start + csize))
    assert.equal(data.length, size, name + ' size')
    assert.equal(crc32(data), crc, name + ' crc')
    out[name] = data.toString('utf8')
    at += 46 + nlen + xlen + clen
  }
  return out
}
const doc = {
  title: 'Invoices',
  columns: [
    { key: 'a', label: 'Reference' },
    { key: 'b', label: 'Total (minor units)' },
    { key: 'c', label: 'Note' },
  ],
  rows: [
    ['INV-1', 1500, 'plain'],
    ['INV-2', 0, '=SUM(A1:A9) & <b>"quoted"</b>'],
    ['INV-3', null, 'مرحبا \u0001 ok'],
  ],
}

test('xlsx: a valid package whose sheet holds the table, text kept inert', () => {
  const files = unzip(writeXlsx(doc))
  assert.deepEqual(Object.keys(files).sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/_rels/workbook.xml.rels',
    'xl/workbook.xml',
    'xl/worksheets/sheet1.xml',
  ])
  const sheet = files['xl/worksheets/sheet1.xml']
  assert.match(sheet, /<c r="A1" t="inlineStr"><is><t xml:space="preserve">Reference<\/t><\/is><\/c>/)
  assert.match(sheet, /<c r="B2"><v>1500<\/v><\/c>/)
  assert.match(sheet, /<c r="B3"><v>0<\/v><\/c>/)
  assert.ok(!/r="B4"/.test(sheet), 'an empty value writes no cell')
  // A formula-looking value is stored as text, and markup is escaped.
  assert.match(
    sheet,
    /t="inlineStr"><is><t xml:space="preserve">=SUM\(A1:A9\) &amp; &lt;b&gt;&quot;quoted&quot;&lt;\/b&gt;</,
  )
  // Other scripts survive; control characters do not.
  assert.ok(sheet.includes('مرحبا'))
  assert.ok(!sheet.includes('\u0001'))
  assert.match(files['xl/workbook.xml'], /<sheet name="Invoices" sheetId="1" r:id="rId1"\/>/)
  // The same table gives the same bytes.
  assert.ok(writeXlsx(doc).equals(writeXlsx(doc)))
})

test('xlsx: a sheet name cannot carry characters a workbook forbids', () => {
  const files = unzip(writeXlsx({ ...doc, title: 'a/b:c*d?[e]\\' + 'x'.repeat(40) }))
  const name = /<sheet name="([^"]*)"/.exec(files['xl/workbook.xml'])[1]
  assert.ok(name.length <= 31)
  assert.ok(!/[\\/?*[\]:]/.test(name))
})

test('xlsx: a long table keeps its row numbers in order', () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ['R' + i, i, null])
  const sheet = unzip(writeXlsx({ ...doc, rows }))['xl/worksheets/sheet1.xml']
  assert.match(sheet, /<row r="1001"><c r="A1001" t="inlineStr"><is><t xml:space="preserve">R999</)
  assert.equal((sheet.match(/<row /g) ?? []).length, 1001)
})

/** The cross-reference table must point at the exact byte where each object starts. */
function checkPdf(buf) {
  const s = buf.toString('latin1')
  assert.ok(s.startsWith('%PDF-1.4'))
  assert.ok(s.endsWith('%%EOF\n'))
  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(s)[1])
  assert.equal(s.slice(start, start + 4), 'xref')
  const size = Number(/trailer\n<< \/Size (\d+)/.exec(s)[1])
  const table = s
    .slice(start)
    .split('\n')
    .slice(2, 2 + size)
  assert.equal(table[0], '0000000000 65535 f ')
  table.slice(1).forEach((line, i) => {
    const at = Number(line.slice(0, 10))
    assert.equal(s.slice(at, at + String(i + 1).length + 6), `${i + 1} 0 obj`, 'object ' + (i + 1))
  })
  return s
}

test('pdf: a well-formed file with a title, headings and rows', () => {
  const s = checkPdf(writePdf(doc))
  assert.match(s, /\/Count 1 /)
  assert.ok(s.includes('(Invoices) Tj'))
  assert.ok(s.includes('(Reference) Tj'))
  assert.ok(s.includes('(INV-1) Tj'))
  assert.ok(s.includes('(Page 1 of 1) Tj'))
})

test('pdf: text is escaped, other scripts become a question mark, long text is cut', () => {
  const s = checkPdf(writePdf({ ...doc, rows: [['a(b)c\\d', 1, 'مرحبا ' + 'x'.repeat(200)]] }))
  assert.ok(s.includes('(a\\(b\\)c\\\\d) Tj'))
  assert.ok(s.includes('(????? '))
  assert.ok(!/x{100}/.test(s), 'long values are cut to the column')
  assert.ok(s.includes('..) Tj'))
})

test('pdf: many rows go over several pages, and an empty table says so', () => {
  const rows = Array.from({ length: 200 }, (_, i) => ['R' + i, i, 'n'])
  const many = checkPdf(writePdf({ ...doc, rows }))
  const pages = Number(/\/Count (\d+)/.exec(many)[1])
  assert.ok(pages >= 4)
  assert.ok(many.includes(`(Page ${pages} of ${pages}) Tj`))
  assert.ok(many.includes('(R199) Tj'))
  const none = checkPdf(writePdf({ ...doc, rows: [] }))
  assert.match(none, /\/Count 1 /)
  assert.ok(none.includes('(No records) Tj'))
})

test('export table: only the allow-listed columns leave the system', () => {
  for (const report of Object.keys(EXPORT_COLUMNS)) {
    const keys = EXPORT_COLUMNS[report].map((c) => c.key)
    assert.ok(!keys.some((k) => /proof|evidence|destination|token|cipher/.test(k)), report)
  }
  const t = exportDocument('invoices', [
    { ref: 'I-1', total: 900, proof: 'secret-asset', evidence: 'x', state: 'issued', job: 'j' },
  ])
  assert.deepEqual(
    t.columns.map((c) => c.key),
    EXPORT_COLUMNS.invoices.map((c) => c.key),
  )
  assert.ok(!JSON.stringify(t).includes('secret-asset'))
  assert.equal(t.rows[0][EXPORT_COLUMNS.invoices.findIndex((c) => c.key === 'total')], 900)
  assert.equal(t.rows[0][EXPORT_COLUMNS.invoices.findIndex((c) => c.key === 'issued')], null)
})

test('export filter: whole-day period, inclusive of both days, and state', () => {
  const at = (s) => ({ created_at: s, state: 'issued' })
  const f = { starts: '2026-01-01', ends: '2026-01-31' }
  assert.equal(exportMatches('invoices', f, at('2026-01-01T00:00:00.000000Z')), true)
  assert.equal(exportMatches('invoices', f, at('2026-01-31T23:59:59.999999Z')), true)
  assert.equal(exportMatches('invoices', f, at('2025-12-31T23:59:59.999999Z')), false)
  assert.equal(exportMatches('invoices', f, at('2026-02-01T00:00:00.000000Z')), false)
  assert.equal(exportMatches('invoices', {}, at('1999-01-01T00:00:00Z')), true)
  assert.equal(exportMatches('invoices', { status: 'draft' }, at('2026-01-05T00:00:00Z')), false)
  assert.equal(exportMatches('invoices', f, { state: 'issued' }), false) // no date, no place in a period
  // A report dates its records by its own field.
  assert.equal(
    exportMatches('expenses', f, {
      incurred: '2026-01-10T00:00:00Z',
      created_at: '2020-01-01T00:00:00Z',
    }),
    true,
  )
})
