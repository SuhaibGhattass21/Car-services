import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { QuoteLineService } from '../../application/services/quote-line.service'
import {
  LINE_FILTER_NAMES,
  quoteLineFilterOf,
  quoteLineListing,
} from '../../domain/rules/quote-line.rules'

@Controller('quote-lines')
export class QuoteLinesController {
  constructor(private readonly lines: QuoteLineService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let filter, page
      try {
        filter = quoteLineFilterOf(query)
        page = pageOf(quoteLineListing(filter), query, LINE_FILTER_NAMES)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the filters and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.lines.list(actor, filter, page)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the quote line id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.lines.read(actor, id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
