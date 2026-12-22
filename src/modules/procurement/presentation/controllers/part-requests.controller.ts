import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { PartRequestService } from '../../application/services/part-request.service'
import {
  newPartRequestOf,
  PART_FILTERS,
  partActionOf,
  partFiltersOf,
  partListing,
  type PartAction,
} from '../../domain/rules/part-request.rules'

type Req_ = { actor?: Actor }

@Controller('part-requests')
export class PartRequestsController {
  constructor(private readonly parts: PartRequestService) {}

  @Get()
  async list(
    @Req() req: Req_,
    @Query() query: Record<string, unknown>,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let filter, page
      try {
        filter = partFiltersOf(query)
        page = pageOf(partListing(filter), query, PART_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the filters and paging', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.parts.list(actor, page, filter)
    } catch (e) {
      throw problem(e, correlation)
    }
  }

  private async one<T>(req: Req_, id: string, res: Reply, run: (a: Actor, id: string) => Promise<T>) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the part request id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await run(actor, id.toLowerCase())
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id')
  read(@Req() req: Req_, @Param('id') id: string, @Res({ passthrough: true }) res: Reply) {
    return this.one(req, id, res, (a, i) => this.parts.read(a, i))
  }
  @Post()
  @HttpCode(200)
  async create(
    @Req() req: Req_,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = newPartRequestOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the work order, description, quantity, unit, specification and condition',
            correlation,
          )
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.parts.create(actor, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }

  private async act(
    type: PartAction['type'],
    req: Req_,
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let action: PartAction
      try {
        action = partActionOf(type, body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the request body', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.parts.act(actor, id.toLowerCase(), version, action, {
        key,
        correlation,
      })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/availability')
  @HttpCode(200)
  availability(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act('availability', r, id, b, k, m, res)
  }
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(
    @Req() r: Req_,
    @Param('id') id: string,
    @Body() b: unknown,
    @Headers('idempotency-key') k: string | undefined,
    @Headers('if-match') m: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act('cancel', r, id, b, k, m, res)
  }
}
