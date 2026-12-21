import { Controller, Get, Param, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { isUuid } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { RequestOfferService } from '../../application/services/request-offer.service'

@Controller('requests')
export class RequestOfferController {
  constructor(private readonly offers: RequestOfferService) {}
  @Get(':id/offer')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the request id', correlation)
      const o = await this.offers.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      return o
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
