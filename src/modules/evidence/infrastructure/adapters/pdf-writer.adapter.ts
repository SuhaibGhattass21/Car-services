import type { ExportDocument } from '../../domain/rules/export-file.rules'

const WIDTH = 842 // A4 landscape, in points
const HEIGHT = 595
const MARGIN = 36
const SIZE = 7
const LEADING = 10
const FIRST_ROW = HEIGHT - MARGIN - 38
const PER_PAGE = Math.floor((FIRST_ROW - 40) / LEADING) + 1

/**
 * Text for a built-in PDF font. Only Latin text can be shown, so any other character becomes "?";
 * the spreadsheet format keeps every character.
 */
const latin = (s: string) =>
  Array.from(s)
    .map((c) => {
      const n = c.codePointAt(0) ?? 63
      return (n >= 32 && n <= 126) || (n >= 160 && n <= 255) ? c : '?'
    })
    .join('')
const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
const fit = (s: string, chars: number) =>
  s.length > chars ? s.slice(0, Math.max(chars - 2, 0)) + '..' : s
const text = (x: number, y: number, font: 'F1' | 'F2', size: number, s: string) =>
  `BT /${font} ${size} Tf ${x} ${y} Td (${escape(latin(s))}) Tj ET\n`

/** A plain paginated table on A4 landscape pages, in the standard Helvetica fonts. */
export function writePdf(doc: ExportDocument): Buffer {
  const usable = WIDTH - MARGIN * 2
  const colWidth = usable / Math.max(doc.columns.length, 1)
  const chars = Math.max(Math.floor((colWidth - 4) / (SIZE * 0.52)), 3)
  const pages: string[] = []
  const total = Math.max(Math.ceil(doc.rows.length / PER_PAGE), 1)
  for (let p = 0; p < total; p++) {
    let s = text(MARGIN, HEIGHT - MARGIN, 'F2', 12, doc.title)
    s += text(WIDTH - MARGIN - 60, HEIGHT - MARGIN, 'F1', 8, `Page ${p + 1} of ${total}`)
    doc.columns.forEach((c, i) => {
      s += text(MARGIN + i * colWidth, HEIGHT - MARGIN - 22, 'F2', SIZE, fit(c.label, chars))
    })
    const rows = doc.rows.slice(p * PER_PAGE, (p + 1) * PER_PAGE)
    if (doc.rows.length === 0) s += text(MARGIN, FIRST_ROW, 'F1', SIZE, 'No records')
    rows.forEach((r, y) =>
      r.forEach((v, i) => {
        if (v !== null)
          s += text(MARGIN + i * colWidth, FIRST_ROW - y * LEADING, 'F1', SIZE, fit(String(v), chars))
      }),
    )
    pages.push(s)
  }
  // Objects: 1 catalog, 2 pages, 3 and 4 fonts, then a page and its content stream for each page.
  const objects: string[] = []
  const kids = pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')
  objects.push('<< /Type /Catalog /Pages 2 0 R >>')
  objects.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  pages.forEach((content, i) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${WIDTH} ${HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
    )
    objects.push(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}endstream`)
  })
  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')]
  const offsets: number[] = []
  let at = chunks[0].length
  objects.forEach((o, i) => {
    offsets.push(at)
    const b = Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1')
    chunks.push(b)
    at += b.length
  })
  const xref =
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`
  chunks.push(Buffer.from(xref, 'latin1'))
  return Buffer.concat(chunks)
}
