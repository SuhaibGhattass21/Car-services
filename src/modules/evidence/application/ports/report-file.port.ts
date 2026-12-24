import type { ExportDocument } from '../../domain/rules/export-file.rules'

/** Turns the table of an export into the bytes of a file. */
export interface ReportFile {
  render(format: string, doc: ExportDocument): Buffer
}
