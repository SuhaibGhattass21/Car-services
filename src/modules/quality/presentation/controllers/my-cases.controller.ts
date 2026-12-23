import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { MyCaseService } from '../../application/services/my-case.service'
import { MY_CASES_LISTING } from '../../domain/rules/case.rules'

@Controller('me/cases')
export class MyCasesController {
  constructor(private readonly cases: MyCaseService) {}
  @Get()
  async list(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page
      try {
        page = pageOf(MY_CASES_LISTING, query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging fields', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.cases.list(actor, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
