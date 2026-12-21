import { Controller, Get, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { PartnerService } from '../../application/services/partner.service'
import { PARTNER_FILTERS, partnerFiltersOf, partnerListing } from '../../domain/rules/partner.rules'

@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnerService) {}
  @Get('availability')
  async availability(
    @Req() req: { actor?: Actor },
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let page, filters
      try {
        filters = partnerFiltersOf(query)
        page = pageOf(partnerListing(filters), query, PARTNER_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the make and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.partners.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
