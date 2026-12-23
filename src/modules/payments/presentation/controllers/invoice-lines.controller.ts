import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { InvoiceLineService } from '../../application/services/invoice-line.service'
import {
  INVOICE_LINE_FILTERS,
  invoiceLineFiltersOf,
  invoiceLineListing,
} from '../../domain/rules/invoice-line.rules'

@Controller('invoice-lines')
export class InvoiceLinesController {
  constructor(private readonly lines: InvoiceLineService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page, filters
      try {
        filters = invoiceLineFiltersOf(query)
        page = pageOf(invoiceLineListing(filters), query, INVOICE_LINE_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the invoice line filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.lines.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the invoice line id', correlation)
      const out = await this.lines.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
