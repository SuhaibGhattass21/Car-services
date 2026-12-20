import { Controller, Get, Param, Query, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { bad, problem, type Reply } from '../../../../shared/http'
import { OfferingService } from '../../application/services/offering.service'
import { offeringListing, questionListing, vehicleOf } from '../../domain/rules/offering.rules'

/** Public. Anyone may browse what is on offer. */
@Controller('catalog')
export class OfferingsController {
  constructor(private readonly offerings: OfferingService) {}
  @Get()
  async list(@Query() query: Record<string, unknown>, @Res({ passthrough: true }) res: Reply) {
    const correlation = randomUUID()
    try {
      let page, vehicle
      try {
        vehicle = vehicleOf(query)
        page = pageOf(offeringListing(vehicle), query, ['make', 'model', 'year'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the catalog filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'public, max-age=60')
      return await this.offerings.list(page, vehicle)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/questions')
  async questions(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let page
      try {
        if (!isUuid(id)) throw new InvalidInput()
        page = pageOf(questionListing(id.toLowerCase()), query)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the service id and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'public, max-age=60')
      return await this.offerings.questions(id.toLowerCase(), page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
