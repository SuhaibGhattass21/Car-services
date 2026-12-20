import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { SubmissionService } from '../../application/services/submission.service'
import {
  submissionFiltersOf,
  submissionListing,
  SUBMISSION_FILTERS,
} from '../../domain/rules/submission.rules'

@Controller('submissions')
export class SubmissionsController {
  constructor(private readonly submissions: SubmissionService) {}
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
        filters = submissionFiltersOf(query)
        page = pageOf(submissionListing(filters), query, [...SUBMISSION_FILTERS])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the submission filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.submissions.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the submission id', correlation)
      const a = await this.submissions.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${a.version}"`)
      return a
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
