import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { TriageService } from '../../application/services/triage.service'
import { TRIAGE_FILTERS, triageFiltersOf, triageListing } from '../../domain/rules/triage.rules'

@Controller('triages')
export class TriagesController {
  constructor(private readonly triages: TriageService) {}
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
        filters = triageFiltersOf(query)
        page = pageOf(triageListing(filters), query, TRIAGE_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the triage filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.triages.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the triage id', correlation)
      const c = await this.triages.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${c.version}"`)
      return c
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
