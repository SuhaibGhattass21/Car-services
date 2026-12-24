import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { TimelineService } from '../../application/services/timeline.service'
import { timelineListing } from '../../domain/rules/timeline.rules'

@Controller('jobs')
export class TimelineController {
  constructor(private readonly timeline: TimelineService) {}
  @Get(':id/timeline')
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
        page = pageOf(timelineListing(job), query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging fields', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.timeline.list(actor, job, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
