import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { FieldLegService } from '../../application/services/field-leg.service'
import { fieldLegListing } from '../../domain/rules/field-leg.rules'

@Controller('field/legs')
export class FieldLegsController {
  constructor(private readonly legs: FieldLegService) {}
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
        page = pageOf(fieldLegListing, query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.legs.list(actor, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
