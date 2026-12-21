import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { RequestItemService } from '../../application/services/request-item.service'
import {
  REQUEST_ITEM_FILTERS,
  requestItemFiltersOf,
  requestItemListing,
} from '../../domain/rules/request-item.rules'

@Controller('request-items')
export class RequestItemsController {
  constructor(private readonly items: RequestItemService) {}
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
        filters = requestItemFiltersOf(query)
        page = pageOf(requestItemListing(filters), query, REQUEST_ITEM_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the request item filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.items.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the request item id', correlation)
      const i = await this.items.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${i.version}"`)
      return i
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
