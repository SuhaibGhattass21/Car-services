import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { QuoteRevisionService } from '../../application/services/quote-revision.service'
import { quoteRevisionListing } from '../../domain/rules/quote-revision.rules'

@Controller('jobs')
export class JobQuoteRevisionsController {
  constructor(private readonly revisions: QuoteRevisionService) {}
  @Get(':id/quote-revisions')
  async list(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the job id', correlation)
      const job = id.toLowerCase()
      let page
      try {
        page = pageOf(quoteRevisionListing(job), query)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.revisions.list(actor, job, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
