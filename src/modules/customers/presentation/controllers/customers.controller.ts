import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, versionOf, type Reply } from '../../../../shared/http'
import { CustomerService } from '../../application/services/customer.service'
import {
  customerFiltersOf,
  customerListing,
  deactivationOf,
  newCustomerOf,
} from '../../domain/rules/customer.rules'

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomerService) {}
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
        filters = customerFiltersOf(query)
        page = pageOf(customerListing(filters), query, ['actor'])
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the customer filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.customers.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async link(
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
        value = newCustomerOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_INPUT', 'Check the customer fields', correlation)
        throw e
      }
      if (!key || key.length > 200)
        throw bad('INVALID_INPUT', 'Idempotency-Key is required', correlation)
      const out = await this.customers.link(actor, value, { key, correlation })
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the customer id', correlation)
      const c = await this.customers.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${c.version}"`)
      return c
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Get(':id/contact')
  async contact(
    @Req() req: { actor?: Actor },
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Reply,
  ) {
    const correlation = randomUUID()
    try {
      const actor = requireActor(req)
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the customer id', correlation)
      res.setHeader('Cache-Control', 'no-store')
      return await this.customers.contact(actor, id.toLowerCase(), correlation)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post(':id/deactivate')
  @HttpCode(200)
  async deactivate(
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
        value = deactivationOf(body)
      } catch (e) {
        if (e instanceof InvalidInput) throw bad('INVALID_INPUT', 'Check the review case', correlation)
        throw e
      }
      const version = versionOf(match)
      if (!isUuid(id) || version === undefined || !key || key.length > 200)
        throw bad('INVALID_INPUT', 'Check the id, Idempotency-Key and If-Match', correlation)
      const out = await this.customers.deactivate(actor, id.toLowerCase(), value, version, {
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
}
