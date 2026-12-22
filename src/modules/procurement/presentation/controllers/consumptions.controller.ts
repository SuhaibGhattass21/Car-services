import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { ConsumptionService } from '../../application/services/consumption.service'
import {
  newConsumptionOf,
  CONSUMPTION_FILTERS,
  consumptionFiltersOf,
  consumptionListing,
} from '../../domain/rules/consumption.rules'

@Controller('consumptions')
export class ConsumptionsController {
  constructor(private readonly logs: ConsumptionService) {}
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
        filters = consumptionFiltersOf(query)
        page = pageOf(consumptionListing(filters), query, CONSUMPTION_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the consumption filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.logs.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async write(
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
        value = newConsumptionOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the consumption fields', correlation)
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.logs.create(actor, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the consumption id', correlation)
      const out = await this.logs.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
