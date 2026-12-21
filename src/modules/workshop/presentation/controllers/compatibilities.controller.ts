import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Req, Res } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid, pageOf } from '../../../../shared/paging'
import { requireActor, type Actor } from '../../../../shared/actor'
import { bad, problem, type Reply } from '../../../../shared/http'
import { CompatibilityService } from '../../application/services/compatibility.service'
import {
  COMPATIBILITY_FILTERS,
  compatibilityFiltersOf,
  compatibilityListing,
  newCompatibilityOf,
} from '../../domain/rules/compatibility.rules'

@Controller('compatibilities')
export class CompatibilitiesController {
  constructor(private readonly index: CompatibilityService) {}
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
        filters = compatibilityFiltersOf(query)
        page = pageOf(compatibilityListing(filters), query, COMPATIBILITY_FILTERS)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad('INVALID_QUERY', 'Check the compatibility filters', correlation)
        throw e
      }
      res.setHeader('Cache-Control', 'no-store')
      return await this.index.list(actor, page, filters)
    } catch (e) {
      throw problem(e, correlation)
    }
  }
  @Post()
  @HttpCode(200)
  async record(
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
        value = newCompatibilityOf(body)
      } catch (e) {
        if (e instanceof InvalidInput)
          throw bad(
            'INVALID_INPUT',
            'Check the provider, make, model, category and specification',
            correlation,
          )
        throw e
      }
      if (!key || key.length > 200) throw bad('INVALID_INPUT', 'Check the Idempotency-Key', correlation)
      const out = await this.index.create(actor, value, { key, correlation })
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
      if (!isUuid(id)) throw bad('INVALID_INPUT', 'Check the compatibility id', correlation)
      const c = await this.index.read(actor, id.toLowerCase())
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('ETag', `"${c.version}"`)
      return c
    } catch (e) {
      throw problem(e, correlation)
    }
  }
}
