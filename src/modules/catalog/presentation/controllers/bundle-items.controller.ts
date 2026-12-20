import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import {
  bundleItemFiltersOf,
  bundleItemListing,
  bundleItemOf,
} from '../../domain/rules/bundle-item.rules'
import { isUuid, pageOf } from '../../../../shared/paging'
import { BundleItemService } from '../../application/services/bundle-item.service'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'

@Controller('bundle-items')
export class BundleItemsController {
  constructor(private readonly bundleItems: BundleItemService) {}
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
        filters = bundleItemFiltersOf(query)
        page = pageOf(bundleItemListing(filters), query, ['bundle', 'service'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the bundle item filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.bundleItems.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the bundle item id', correlation)
      const d = await this.bundleItems.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${d.version}"`)
      return d
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async create(
    @Req() req: { actor?: Actor },
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = bundleItemOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the bundle item fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.bundleItems.create(actor, value, { key, id: randomUUID(), correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
