import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { RequestService } from '../../application/services/request.service'
import {
  REQUEST_FILTERS,
  newRequestOf,
  requestFiltersOf,
  requestListing,
} from '../../domain/rules/request.rules'

@Controller('requests')
export class RequestsController {
  constructor(private readonly requests: RequestService) {}
  @Get(':id')
  async read(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the request id', correlation)
      const r = await this.requests.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${r.version}"`)
      return r
    } catch (e) {
      throw problem(e, correlation)
    }
  }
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
        filters = requestFiltersOf(query)
        page = pageOf(requestListing(filters), query, REQUEST_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the request filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.requests.list(actor, page, filters)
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
        value = newRequestOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the vehicle, services, issue, place and time', correlation)
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.requests.create(actor, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
