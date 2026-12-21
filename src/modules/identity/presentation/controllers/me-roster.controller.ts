import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { rosterListing, windowOf } from '../../domain/rules/roster.rules'
import { RosterService } from '../../application/services/roster.service'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'

@Controller('me/roster')
export class MeRosterController {
  constructor(private readonly roster: RosterService) {}
  @Get()
  async mine(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page, window
      try {
        window = windowOf(query)
        page = pageOf(rosterListing(window), query, ['starts', 'ends'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the starts and ends window', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.roster.mine(actor, page, window)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
