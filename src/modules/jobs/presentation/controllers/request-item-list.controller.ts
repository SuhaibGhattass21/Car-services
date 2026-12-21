import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ItemsOfRequestService } from '../../application/services/items-of-request.service'
import { itemsOfRequestListing } from '../../domain/rules/request-item.rules'

@Controller('requests')
export class RequestItemListController {
  constructor(private readonly items: ItemsOfRequestService) {}
  @Get(':id/items')
  async list(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the request id', correlation)
      const request = id.toLowerCase()
      let page
      try {
        page = pageOf(itemsOfRequestListing(request), query, [])
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_QUERY', 'Check the paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.items.list(actor, request, page)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
