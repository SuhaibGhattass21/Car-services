import type { ReportFile } from '../../application/ports/report-file.port'
import type { ExportDocument } from '../../domain/rules/export-file.rules'
import { writePdf } from './pdf-writer.adapter'
import { writeXlsx } from './xlsx-writer.adapter'

/** The built-in writers; no outside library is involved. */
export class BuiltInReportFile implements ReportFile {
  render(format: string, doc: ExportDocument) {
    if (format === 'xlsx') return writeXlsx(doc)
    if (format === 'pdf') return writePdf(doc)
    throw new Error('Unknown export format')
  }
}
