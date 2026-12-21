import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { JobService } from '../../application/services/job.service'
import { JOB_FILTERS, jobFiltersOf, jobListing } from '../../domain/rules/job.rules'

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobService) {}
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
        filters = jobFiltersOf(query)
        page = pageOf(jobListing(filters), query, JOB_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the job filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.jobs.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the job id', correlation)
      const j = await this.jobs.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${j.version}"`)
      return j
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
