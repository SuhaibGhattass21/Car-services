import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { SettlementService } from '../../application/services/settlement.service'
import {
  SETTLEMENT_FILTERS,
  newSettlementOf,
  settlementFiltersOf,
  settlementListing,
  settlementPaymentOf,
  settlementReversalOf,
} from '../../domain/rules/settlement.rules'

type Ctx = { key: string; correlation: string }
@Controller('settlements')
export class SettlementsController {
  constructor(private readonly settlements: SettlementService) {}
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
        filters = settlementFiltersOf(query)
        page = pageOf(settlementListing(filters), query, SETTLEMENT_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the settlement filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.settlements.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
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
        value = newSettlementOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the payee, amount, method, reference and matched expenses',
            correlation,
          )
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.settlements.create(actor, randomUUID(), value, { key, correlation })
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the settlement id', correlation)
      const out = await this.settlements.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private async act<V>(
    req: { actor?: Actor },
    id: string,
    body: unknown,
    key: string | undefined,
    match: string | undefined,
    res: Reply,
    parse: (b: unknown) => V,
    run: (actor: Actor, id: string, version: number, v: V, ctx: Ctx) => Promise<{ version: number }>,
    what: string,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value: V
      try {
        value = parse(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', what, correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !key || key.length > 200 || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await run(actor, id.toLowerCase(), version, value, { key, correlation })
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${out.version}"`)
      return out
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/approve')
  @HttpCode(200)
  approve(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act(
      req,
      id,
      undefined,
      key,
      match,
      res,
      () => undefined,
      (a, i, v, _x, c) => this.settlements.approve(a, i, v, c),
      'Check the settlement',
    )
  }
  @Post(':id/pay')
  @HttpCode(200)
  pay(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act(
      req,
      id,
      body,
      key,
      match,
      res,
      settlementPaymentOf,
      (a, i, v, x, c) => this.settlements.pay(a, i, v, x, c),
      'Check the proof and payment time',
    )
  }
  @Post(':id/reverse')
  @HttpCode(200)
  reverse(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    return this.act(
      req,
      id,
      body,
      key,
      match,
      res,
      settlementReversalOf,
      (a, i, v, x, c) => this.settlements.reverse(a, i, v, x, c),
      'Check the exception, proof and reason',
    )
  }
}
