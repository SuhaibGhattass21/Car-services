import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { FeeOfferService } from '../../application/services/fee-offer.service'
import {
  acceptOf,
  declineOf,
  FEE_OFFER_FILTERS,
  feeOfferFiltersOf,
  feeOfferListing,
  reviewOf,
} from '../../domain/rules/fee-offer.rules'

const keyOk = (k: string | undefined): k is string => !!k && k.length <= 200
@Controller('fee-offers')
export class FeeOffersController {
  constructor(private readonly offers: FeeOfferService) {}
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
        filters = feeOfferFiltersOf(query)
        page = pageOf(feeOfferListing(filters), query, FEE_OFFER_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the fee offer filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.offers.list(actor, page, filters)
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the fee offer id', correlation)
      const o = await this.offers.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${o.version}"`)
      return o
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/summary')
  async summary(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Headers('x-request-capability') capability: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the fee offer id', correlation)
      const s = await this.offers.summary(req.actor, capability, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${s.version}"`)
      const { version: _version, ...body } = s
      return body
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/review')
  @HttpCode(200)
  async review(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      let value
      try {
        value = reviewOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the review fields', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || !keyOk(key) || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.offers.review(actor, id.toLowerCase(), value, version, { key, correlation })
      return this.sent(res, out)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/publish')
  @HttpCode(200)
  async publish(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: string | undefined,
    @Headers('if-match') match: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (
        body !== undefined &&
        !(typeof body === 'object' && body !== null && Object.keys(body).length === 0)
      )
        throw bad('INVALID_INPUT', 'This operation takes no body', correlation)
      const version = versionOf(match)
      if (!isUuid(id) || !keyOk(key) || version === undefined)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.offers.publish(actor, id.toLowerCase(), version, { key, correlation })
      return this.sent(res, out)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/accept')
  @HttpCode(200)
  async accept(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-request-capability') capability: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        value = acceptOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the acceptance fields', correlation)
        throw e
      }
      if (!isUuid(id) || !keyOk(key))
        throw bad('INVALID_INPUT', 'Check the id and Idempotency-Key', correlation)
      const out = await this.offers.accept(req.actor, capability, id.toLowerCase(), value, {
        key,
        correlation,
      })
      return this.sent(res, out)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/decline')
  @HttpCode(200)
  async decline(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Body() body: unknown,
    @Headers('x-request-capability') capability: string | undefined,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      let value
      try {
        value = declineOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the decline fields', correlation)
        throw e
      }
      if (!isUuid(id) || !keyOk(key))
        throw bad('INVALID_INPUT', 'Check the id and Idempotency-Key', correlation)
      const out = await this.offers.decline(req.actor, capability, id.toLowerCase(), value, {
        key,
        correlation,
      })
      return this.sent(res, out)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  private sent(res: Reply, out: { version: number }) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('ETag', `"${out.version}"`)
    return out
  }
}
